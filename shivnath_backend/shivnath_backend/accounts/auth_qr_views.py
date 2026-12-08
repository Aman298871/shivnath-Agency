import datetime
import hashlib
import json
import os
import re
import secrets
import urllib.error
import urllib.parse
import urllib.request

from django.conf import settings
from django.contrib.auth.models import User
from django.db import transaction
from django.utils import timezone
from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.tokens import RefreshToken

from .models import (
    CustomerFranchiseRelationship,
    FranchiseProfile,
    MobileOTPChallenge,
    UserProfile,
)


def _clean_indian_phone(raw_phone):
    cleaned = re.sub(r'[\s\-\+]', '', str(raw_phone or ''))
    if cleaned.startswith('91') and len(cleaned) == 12:
        cleaned = cleaned[2:]
    if not re.fullmatch(r'[6-9][0-9]{9}', cleaned):
        return None
    return cleaned


def _hash_otp(phone, otp_code):
    secret = settings.SECRET_KEY.encode('utf-8')
    return hashlib.sha256(f"{phone}:{otp_code}".encode('utf-8') + secret).hexdigest()


def _ensure_customer_qr_token(profile):
    if not profile.qr_token:
        profile.qr_token = f"WW-CUST-{secrets.token_hex(8).upper()}"
        profile.save(update_fields=['qr_token'])
    return profile.qr_token


def _ensure_customer_franchise_rel(user, profile):
    if CustomerFranchiseRelationship.objects.filter(customer=user).exists():
        return
    assigned = (
        FranchiseProfile.objects.filter(is_headquarters=True, status='approved').first()
        or FranchiseProfile.objects.filter(status='approved').first()
    )
    if assigned:
        CustomerFranchiseRelationship.objects.create(
            customer=user,
            registered_franchise=assigned,
            current_serving_franchise=assigned,
            pincode=profile.pincode or '',
            locality=profile.locality or '',
            service_status='active',
        )


def _issue_jwt_payload(user, profile):
    refresh = RefreshToken.for_user(user)
    return {
        'success': True,
        'access': str(refresh.access_token),
        'refresh': str(refresh),
        'user': {
            'id': user.id,
            'username': user.username,
            'email': user.email,
            'name': profile.name or user.get_full_name() or user.username,
            'phone': profile.phone or '',
            'role': profile.role,
            'status': profile.status,
            'city': profile.city or '',
            'address': profile.address or '',
            'qr_token': _ensure_customer_qr_token(profile),
            'registered_latitude': str(profile.registered_latitude) if profile.registered_latitude is not None else None,
            'registered_longitude': str(profile.registered_longitude) if profile.registered_longitude is not None else None,
        },
    }


class MobileOTPRequestView(APIView):
    """Generates and dispatches a time-limited 6-digit OTP for customer mobile login/registration."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        phone = _clean_indian_phone(request.data.get('phone'))
        if not phone:
            return Response(
                {'success': False, 'message': 'Please enter a valid 10-digit Indian mobile number.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        now = timezone.now()
        window_start = now - datetime.timedelta(minutes=15)
        recent = MobileOTPChallenge.objects.filter(phone=phone, created_at__gte=window_start).order_by('-created_at')
        latest = recent.first()
        if latest and (now - latest.last_sent_at).total_seconds() < 30:
            return Response(
                {'success': False, 'message': 'Please wait 30 seconds before requesting another OTP.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )
        if recent.count() >= 5:
            return Response(
                {'success': False, 'message': 'OTP resend limit reached. Try again after 15 minutes.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        otp_code = f"{secrets.randbelow(900000) + 100000}"
        challenge = MobileOTPChallenge.objects.create(
            phone=phone,
            otp_hash=_hash_otp(phone, otp_code),
            purpose=request.data.get('purpose', 'login') or 'login',
            resend_count=(recent.count() + 1),
            expires_at=now + datetime.timedelta(minutes=5),
        )

        # Optional SMS webhook delivery when configured in environment
        sms_url = os.environ.get('SMS_OTP_WEBHOOK_URL', '').strip()
        if sms_url:
            try:
                payload = json.dumps({'phone': phone, 'otp': otp_code}).encode('utf-8')
                req = urllib.request.Request(sms_url, data=payload, headers={'Content-Type': 'application/json'}, method='POST')
                urllib.request.urlopen(req, timeout=8)
            except Exception:
                pass

        resp = {
            'success': True,
            'message': f'OTP sent to {phone}. Valid for 5 minutes.',
            'expires_in_seconds': 300,
            'challenge_id': challenge.id,
        }
        if settings.DEBUG:
            resp['dev_otp'] = otp_code
        return Response(resp, status=status.HTTP_200_OK)


class MobileOTPVerifyView(APIView):
    """Verifies mobile OTP, creates/links customer account (never elevates roles), and issues JWT."""
    permission_classes = [AllowAny]
    authentication_classes = []

    @transaction.atomic
    def post(self, request):
        phone = _clean_indian_phone(request.data.get('phone'))
        otp_code = str(request.data.get('otp', '')).strip()
        if not phone or not otp_code:
            return Response(
                {'success': False, 'message': 'Valid mobile number and OTP are required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        challenge = MobileOTPChallenge.objects.filter(phone=phone, is_used=False).order_by('-created_at').first()
        if not challenge:
            return Response(
                {'success': False, 'message': 'No active OTP challenge found. Please request a new OTP.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if timezone.now() > challenge.expires_at:
            return Response(
                {'success': False, 'message': 'OTP has expired. Please request a new OTP.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if challenge.attempts >= 5:
            return Response(
                {'success': False, 'message': 'Maximum OTP attempts exceeded. Please request a new OTP.'},
                status=status.HTTP_429_TOO_MANY_REQUESTS,
            )

        if _hash_otp(phone, otp_code) != challenge.otp_hash:
            challenge.attempts += 1
            challenge.save(update_fields=['attempts'])
            return Response(
                {'success': False, 'message': 'Incorrect OTP. Please try again.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        challenge.is_used = True
        challenge.save(update_fields=['is_used'])

        profile = UserProfile.objects.select_related('user').filter(phone=phone).first()
        if profile:
            user = profile.user
            if profile.role != 'customer':
                return Response(
                    {'success': False, 'message': 'Please use standard email/password login for non-customer accounts.'},
                    status=status.HTTP_403_FORBIDDEN,
                )
        else:
            name = (request.data.get('name') or f'Customer {phone[-4:]}').strip()
            email = (request.data.get('email') or f'{phone}@mobile.waterwala.local').strip().lower()
            if User.objects.filter(email__iexact=email).exists():
                email = f'{phone}_{secrets.token_hex(2)}@mobile.waterwala.local'
            user = User.objects.create_user(
                username=email,
                email=email,
                password=secrets.token_urlsafe(16),
                first_name=name,
                is_active=True,
            )
            profile, _ = UserProfile.objects.get_or_create(user=user)
            profile.name = name
            profile.phone = phone
            profile.city = (request.data.get('city') or 'Raipur').strip()
            profile.address = (request.data.get('address') or '').strip()
            profile.registered_latitude = request.data.get('latitude') or None
            profile.registered_longitude = request.data.get('longitude') or None
            profile.role = 'customer'
            profile.status = 'active'
            profile.auth_provider = 'mobile_otp'
            profile.qr_token = f"WW-CUST-{secrets.token_hex(8).upper()}"
            profile.save()
            _ensure_customer_franchise_rel(user, profile)

        return Response(_issue_jwt_payload(user, profile), status=status.HTTP_200_OK)


class GoogleAuthView(APIView):
    """Verifies Google ID token with Google, creates/links customer account, and issues JWT."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def _verify_google_id_token(self, id_token):
        url = f"https://oauth2.googleapis.com/tokeninfo?id_token={urllib.parse.quote(id_token)}"
        req = urllib.request.Request(url, method='GET')
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        expected_aud = os.environ.get('GOOGLE_OAUTH_CLIENT_ID', '').strip()
        if expected_aud and data.get('aud') != expected_aud:
            raise ValueError('Google token audience mismatch.')
        if not data.get('sub') or not data.get('email'):
            raise ValueError('Invalid Google token payload.')
        if str(data.get('email_verified', 'false')).lower() != 'true':
            raise ValueError('Google account email is not verified.')
        return data

    @transaction.atomic
    def post(self, request):
        id_token = str(request.data.get('id_token', '')).strip()
        if not id_token:
            return Response(
                {'success': False, 'message': 'Google id_token is required.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        try:
            gdata = self._verify_google_id_token(id_token)
        except urllib.error.HTTPError:
            return Response(
                {'success': False, 'message': 'Invalid or expired Google token.'},
                status=status.HTTP_401_UNAUTHORIZED,
            )
        except Exception as err:
            return Response(
                {'success': False, 'message': f'Google authentication failed: {err}'},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        sub = gdata['sub']
        email = gdata['email'].strip().lower()
        name = (gdata.get('name') or request.data.get('name') or email.split('@')[0]).strip()
        phone = _clean_indian_phone(request.data.get('phone')) if request.data.get('phone') else None

        profile = UserProfile.objects.select_related('user').filter(google_sub=sub).first()
        if profile:
            user = profile.user
            norm_role = (profile.role or '').strip().lower()
            if norm_role and norm_role != 'customer':
                role_label = norm_role.replace('_', ' ').title()
                return Response(
                    {
                        'success': False,
                        'message': f'This email ({email}) is registered as a {role_label} account. Google Sign-In is only for Customer accounts — please use Email/Password login or pick another Google account.',
                    },
                    status=status.HTTP_403_FORBIDDEN,
                )
        else:
            existing_user = User.objects.filter(email__iexact=email).first()
            if existing_user:
                profile, _ = UserProfile.objects.get_or_create(user=existing_user)
                norm_role = (profile.role or '').strip().lower()
                is_privileged = (
                    existing_user.is_superuser
                    or existing_user.is_staff
                    or hasattr(existing_user, 'franchise_profile')
                )
                if not norm_role and not is_privileged:
                    profile.role = 'customer'
                    norm_role = 'customer'
                elif norm_role != 'customer' or is_privileged:
                    effective_role = norm_role or ('franchise' if hasattr(existing_user, 'franchise_profile') else 'admin')
                    role_label = effective_role.replace('_', ' ').title()
                    return Response(
                        {
                            'success': False,
                            'message': f'This email ({email}) is registered as a {role_label} account. Google Sign-In is only for Customer accounts — please use Email/Password login or pick another Google account.',
                        },
                        status=status.HTTP_403_FORBIDDEN,
                    )
                if profile.role != 'customer':
                    profile.role = 'customer'
                profile.google_sub = sub
                if not profile.qr_token:
                    profile.qr_token = f"WW-CUST-{secrets.token_hex(8).upper()}"
                profile.save(update_fields=['role', 'google_sub', 'qr_token'])
                user = existing_user
            else:
                user = User.objects.create_user(
                    username=email,
                    email=email,
                    password=secrets.token_urlsafe(16),
                    first_name=name,
                    is_active=True,
                )
                profile, _ = UserProfile.objects.get_or_create(user=user)
                profile.name = name
                profile.phone = phone or ''
                profile.city = (request.data.get('city') or 'Raipur').strip()
                profile.address = (request.data.get('address') or '').strip()
                profile.registered_latitude = request.data.get('latitude') or None
                profile.registered_longitude = request.data.get('longitude') or None
                profile.role = 'customer'
                profile.status = 'active'
                profile.google_sub = sub
                profile.auth_provider = 'google'
                profile.qr_token = f"WW-CUST-{secrets.token_hex(8).upper()}"
                profile.save()
                _ensure_customer_franchise_rel(user, profile)

        return Response(_issue_jwt_payload(user, profile), status=status.HTTP_200_OK)


class CustomerQRView(APIView):
    """Returns non-sensitive customer identification QR metadata for the authenticated user."""
    permission_classes = [IsAuthenticated]

    def get(self, request):
        profile, _ = UserProfile.objects.get_or_create(user=request.user)
        token = _ensure_customer_qr_token(profile)
        return Response({
            'success': True,
            'qr_type': 'CUSTOMER',
            'qr_token': token,
            'qr_payload': f"WW:CUST:{token}",
            'name': profile.name or request.user.get_full_name() or request.user.username,
            'city': profile.city or '',
            'role': profile.role,
        })


class CustomerQRLookupView(APIView):
    """Allows authorized admin/staff/franchise users to identify a customer from a scanned QR code."""
    permission_classes = [IsAuthenticated]

    def get(self, request, qr_token):
        caller_prof = getattr(request.user, 'profile', None)
        if not (request.user.is_superuser or (caller_prof and caller_prof.role in ('super_admin', 'admin', 'franchise', 'staff', 'sales_executive'))):
            return Response({'success': False, 'message': 'Not authorized to scan customer QR codes.'}, status=status.HTTP_403_FORBIDDEN)

        clean_tok = qr_token.replace('WW:CUST:', '').strip()
        profile = UserProfile.objects.select_related('user').filter(qr_token=clean_tok).first()
        if not profile:
            return Response({'success': False, 'message': 'Invalid or unknown customer QR code.'}, status=status.HTTP_404_NOT_FOUND)

        return Response({
            'success': True,
            'qr_type': 'CUSTOMER',
            'customer_id': profile.user.id,
            'qr_token': profile.qr_token,
            'name': profile.name or profile.user.get_full_name(),
            'phone': profile.phone or '',
            'city': profile.city or '',
            'address': profile.address or '',
        })
