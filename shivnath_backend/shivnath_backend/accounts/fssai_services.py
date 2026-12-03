import datetime
import json
import os
import re
import socket
import urllib.error
import urllib.request
from django.utils import timezone


# Canonical FSSAI Verification Statuses
FSSAI_STATUS_NOT_SUBMITTED = 'NOT_SUBMITTED'
FSSAI_STATUS_PENDING = 'PENDING_VERIFICATION'
FSSAI_STATUS_UNDER_REVIEW = 'UNDER_REVIEW'
FSSAI_STATUS_VERIFIED = 'VERIFIED'
FSSAI_STATUS_INVALID = 'INVALID_CERTIFICATE'
FSSAI_STATUS_EXPIRED = 'EXPIRED'
FSSAI_STATUS_UNREADABLE = 'DOCUMENT_UNREADABLE'
FSSAI_STATUS_MISMATCH = 'BUSINESS_DETAILS_MISMATCH'
FSSAI_STATUS_SERVICE_UNAVAILABLE = 'VERIFICATION_SERVICE_UNAVAILABLE'
FSSAI_STATUS_CORRECTION_REQUIRED = 'CORRECTION_REQUIRED'
FSSAI_STATUS_REJECTED = 'REJECTED'
FSSAI_STATUS_APPROVED_WITH_EXCEPTION = 'APPROVED_WITH_EXCEPTION'

PROBLEM_STATUSES = {
    FSSAI_STATUS_INVALID,
    FSSAI_STATUS_EXPIRED,
    FSSAI_STATUS_UNREADABLE,
    FSSAI_STATUS_MISMATCH,
    FSSAI_STATUS_CORRECTION_REQUIRED,
    FSSAI_STATUS_REJECTED,
    'FAILED',
}

TECHNICAL_UNAVAILABLE_STATUSES = {
    FSSAI_STATUS_UNDER_REVIEW,
    FSSAI_STATUS_SERVICE_UNAVAILABLE,
    'MANUAL_REVIEW_REQUIRED',
    'UNDER_VERIFICATION',
}

ALLOWED_FSSAI_EXTENSIONS = {'.pdf', '.jpg', '.jpeg', '.png', '.webp'}
MAX_FSSAI_FILE_BYTES = 10 * 1024 * 1024  # 10 MB


def is_authorized_fssai_admin(user):
    """Return True only for Admin / Super Admin / staff / superuser accounts."""
    if not user or not getattr(user, 'is_authenticated', False):
        return False
    if getattr(user, 'is_superuser', False) or getattr(user, 'is_staff', False):
        return True
    profile = getattr(user, 'profile', None)
    return bool(profile and getattr(profile, 'role', '') in ('admin', 'super_admin'))


def get_fssai_status_category(status_code):
    code = (status_code or '').upper()
    if code == FSSAI_STATUS_VERIFIED:
        return 'VERIFIED'
    if code == FSSAI_STATUS_APPROVED_WITH_EXCEPTION:
        return 'EXCEPTION_APPROVED'
    if code in PROBLEM_STATUSES:
        return 'PROBLEM'
    if code in TECHNICAL_UNAVAILABLE_STATUSES:
        return 'TECHNICAL_OR_REVIEW'
    if code == FSSAI_STATUS_NOT_SUBMITTED:
        return 'NOT_SUBMITTED'
    return 'PENDING'


def validate_fssai_format(fssai_number):
    """
    Validates Indian 14-digit FSSAI License / Registration Number format.
    Returns (is_valid: bool, error_message: str)
    """
    if not fssai_number:
        return False, "FSSAI license number is required."
    cleaned = re.sub(r'\s+', '', str(fssai_number))
    if not re.match(r'^[1-9][0-9]{13}$', cleaned):
        if re.match(r'^[0-9]{14}$', cleaned):
            return True, ""
        return False, (
            "FSSAI number must be exactly 14 numeric digits "
            "(e.g. 10022021000123)."
        )
    return True, ""


def normalize_string(s):
    if not s:
        return ""
    s = str(s).lower()
    for word in [
        'pvt', 'ltd', 'private', 'limited', 'llp', 'm/s', 'ms',
        'enterprise', 'enterprises', 'traders', 'agency', 'agencies',
        'beverages', 'foods',
    ]:
        s = re.sub(r'\b' + re.escape(word) + r'\b', '', s)
    s = re.sub(r'[^a-z0-9]', '', s)
    return s.strip()


def check_duplicate_fssai(fssai_number, current_franchise_id=None):
    """
    Checks if this FSSAI number is already registered to another franchise.
    Returns (is_duplicate: bool, conflicting_franchise: FranchiseProfile|None)
    """
    from .models import FranchiseProfile
    if not fssai_number:
        return False, None
    cleaned = re.sub(r'\s+', '', str(fssai_number))
    qs = FranchiseProfile.objects.filter(fssai_number=cleaned)
    if current_franchise_id:
        qs = qs.exclude(id=current_franchise_id)
    existing = qs.first()
    return (existing is not None), existing


def compare_fssai_details(franchise_business_name, official_business_name):
    """
    Compares declared franchise business name with authoritative FSSAI license business name.
    Returns (matches: bool, mismatch_reason: str)
    """
    if not official_business_name:
        return True, ""
    norm_declared = normalize_string(franchise_business_name)
    norm_official = normalize_string(official_business_name)
    if not norm_declared or not norm_official:
        return True, ""
    if norm_declared in norm_official or norm_official in norm_declared:
        return True, ""
    return False, (
        f"Business name mismatch: Declared '{franchise_business_name}' vs "
        f"FSSAI record '{official_business_name}'."
    )


def validate_fssai_document_file(doc):
    """
    Validates uploaded FSSAI certificate file existence, format, size, and basic readability.
    Returns (is_readable: bool, reason: str, metadata: dict)
    """
    if not doc or not getattr(doc, 'document_file', None):
        return False, "No FSSAI certificate file uploaded.", {'has_file': False}

    file_field = doc.document_file
    name = getattr(file_field, 'name', '') or ''
    ext = os.path.splitext(name)[1].lower()
    if ext not in ALLOWED_FSSAI_EXTENSIONS:
        return False, (
            f"Unsupported certificate file format '{ext or 'unknown'}'. "
            f"Allowed formats: PDF, JPG, JPEG, PNG, WEBP."
        ), {'extension': ext}

    try:
        file_size = file_field.size
    except Exception:
        file_size = 0

    if not file_size or file_size <= 0:
        return False, "Uploaded FSSAI certificate file is empty (0 bytes).", {'size': 0}

    if file_size > MAX_FSSAI_FILE_BYTES:
        return False, (
            f"Uploaded FSSAI certificate exceeds maximum 10 MB size limit "
            f"({round(file_size / (1024 * 1024), 2)} MB)."
        ), {'size': file_size}

    try:
        file_field.open('rb')
        header = file_field.read(64)
        file_field.seek(0)
        raw_bytes = file_field.read(min(file_size, 2 * 1024 * 1024))
    except Exception as exc:
        return False, f"Uploaded FSSAI certificate could not be read from storage: {exc}", {'size': file_size}
    finally:
        try:
            file_field.close()
        except Exception:
            pass

    if ext == '.pdf':
        if not header.startswith(b'%PDF-') or len(raw_bytes) < 100:
            return False, (
                "Uploaded PDF file is corrupted or unreadable (missing valid PDF header/content)."
            ), {'extension': ext, 'size': file_size}
        return True, "", {'extension': ext, 'size': file_size, 'kind': 'pdf'}

    # Image readability check (Pillow if available, else magic bytes)
    try:
        from PIL import Image
        import io
        with Image.open(io.BytesIO(raw_bytes)) as img:
            img.verify()
        with Image.open(io.BytesIO(raw_bytes)) as img2:
            width, height = img2.size
        if width < 100 or height < 100:
            return False, (
                f"Uploaded certificate image resolution is too small/unreadable ({width}x{height}px). "
                "Please upload a clear scan or photo (minimum 100x100px)."
            ), {'extension': ext, 'size': file_size, 'width': width, 'height': height}
        return True, "", {'extension': ext, 'size': file_size, 'width': width, 'height': height, 'kind': 'image'}
    except ImportError:
        # Fallback magic-byte validation if Pillow is unavailable
        is_jpeg = header.startswith(b'\xff\xd8\xff')
        is_png = header.startswith(b'\x89PNG\r\n\x1a\n')
        is_webp = header[:4] == b'RIFF' and header[8:12] == b'WEBP'
        if not (is_jpeg or is_png or is_webp) or len(raw_bytes) < 100:
            return False, (
                "Uploaded certificate image is corrupted or unreadable."
            ), {'extension': ext, 'size': file_size}
        return True, "", {'extension': ext, 'size': file_size, 'kind': 'image'}
    except Exception:
        return False, (
            "Uploaded certificate image is corrupted, blurry, or unreadable. "
            "Please upload a valid clear certificate image or PDF."
        ), {'extension': ext, 'size': file_size}


def _map_fssai_status_to_doc_status(fssai_status):
    code = (fssai_status or '').upper()
    if code == FSSAI_STATUS_VERIFIED:
        return 'VERIFIED'
    if code in {FSSAI_STATUS_REJECTED, FSSAI_STATUS_INVALID}:
        return 'REJECTED'
    if code in {
        FSSAI_STATUS_UNREADABLE,
        FSSAI_STATUS_EXPIRED,
        FSSAI_STATUS_CORRECTION_REQUIRED,
        FSSAI_STATUS_APPROVED_WITH_EXCEPTION,
        FSSAI_STATUS_UNDER_REVIEW,
    }:
        return code
    return 'PENDING'


def notify_fssai_event(franchise, event_kind, title, message, notify_admin=True, notify_franchise=True):
    """Send in-app notifications to Admin & Franchise safely."""
    from .models import AdminNotification, FranchiseNotification
    if notify_admin:
        try:
            AdminNotification.objects.create(
                title=title[:200],
                message=message,
                notification_type='fssai_verification',
                reference_id=franchise.id,
            )
        except Exception:
            pass
    if notify_franchise:
        try:
            FranchiseNotification.objects.create(
                franchise=franchise,
                title=title[:200],
                message=message,
                notification_type=event_kind or 'fssai_verification',
                reference_id=franchise.id,
            )
        except Exception:
            pass


def record_fssai_verification(
    franchise,
    new_status,
    verification_source='FoSCoS Portal Manual Review',
    verified_by=None,
    notes='',
    mismatch_reason='',
    failure_reason='',
    official_reference='',
    action_taken='Verification Evaluated',
    verification_result='',
    admin_remarks='',
    document_version=None,
    raw_provider_response=None,
):
    """
    Atomically updates FranchiseProfile FSSAI state, syncs DealerDocument,
    and appends an immutable FSSAIVerificationLog record.
    """
    from .models import FSSAIVerificationLog, DealerDocument

    prev_status = franchise.fssai_verification_status or FSSAI_STATUS_PENDING
    now = timezone.now()

    latest_doc = DealerDocument.objects.filter(
        dealer=franchise,
        document_type='FSSAI_CERTIFICATE'
    ).order_by('-version', '-uploaded_at').first()

    doc_ver = document_version or (latest_doc.version if latest_doc else 1)

    franchise.fssai_verification_status = new_status
    franchise.fssai_verification_source = verification_source
    franchise.fssai_last_checked_at = now
    if notes:
        franchise.fssai_notes = notes
    if failure_reason or mismatch_reason:
        franchise.fssai_rejection_reason = failure_reason or mismatch_reason
    elif new_status in {FSSAI_STATUS_VERIFIED, FSSAI_STATUS_APPROVED_WITH_EXCEPTION}:
        franchise.fssai_rejection_reason = ''

    if new_status == FSSAI_STATUS_VERIFIED:
        franchise.fssai_verified_at = now
        if verified_by:
            franchise.fssai_verified_by = verified_by
        # Clear any prior temporary exception once authoritatively verified
        franchise.fssai_exception_approved = False
    elif verified_by and new_status in {
        FSSAI_STATUS_REJECTED,
        FSSAI_STATUS_INVALID,
        FSSAI_STATUS_CORRECTION_REQUIRED,
        FSSAI_STATUS_UNREADABLE,
        FSSAI_STATUS_EXPIRED,
        FSSAI_STATUS_MISMATCH,
        FSSAI_STATUS_APPROVED_WITH_EXCEPTION,
    }:
        franchise.fssai_verified_at = now
        franchise.fssai_verified_by = verified_by

    franchise.fssai_verification_attempts = (franchise.fssai_verification_attempts or 0) + 1
    franchise.save()

    if latest_doc:
        mapped_doc_status = _map_fssai_status_to_doc_status(new_status)
        latest_doc.verification_status = mapped_doc_status
        latest_doc.rejection_reason = failure_reason or mismatch_reason or ''
        if verified_by and new_status in {
            FSSAI_STATUS_VERIFIED,
            FSSAI_STATUS_REJECTED,
            FSSAI_STATUS_APPROVED_WITH_EXCEPTION,
        }:
            latest_doc.verified_by = verified_by
            latest_doc.verified_at = now
        latest_doc.save(update_fields=[
            'verification_status', 'rejection_reason', 'verified_by', 'verified_at'
        ])

    log = FSSAIVerificationLog.objects.create(
        franchise=franchise,
        fssai_number=(franchise.fssai_number or '')[:14],
        previous_status=prev_status,
        new_status=new_status,
        verification_result=verification_result or new_status,
        verification_source=verification_source[:120],
        mismatch_reason=mismatch_reason,
        failure_reason=failure_reason or mismatch_reason,
        official_reference=official_reference,
        notes=notes,
        admin_remarks=admin_remarks or notes,
        verified_by=verified_by,
        action_taken=action_taken[:100],
        document_version=doc_ver,
        raw_provider_response=raw_provider_response or {},
    )
    return log


def call_external_fssai_provider(fssai_number, api_url, api_key, timeout_seconds=8):
    """
    Isolated adapter for external FSSAI / FoSCoS verification API.
    Separated cleanly so tests can monkeypatch or mock HTTP responses without touching DB logic.
    Returns (outcome, payload_dict, message)
      outcome in: 'ACTIVE', 'INACTIVE', 'EXPIRED', 'TIMEOUT', 'UNAVAILABLE', 'MALFORMED'
    """
    req = urllib.request.Request(
        api_url,
        data=json.dumps({'license_no': fssai_number, 'fssai_number': fssai_number}).encode('utf-8'),
        headers={
            'Content-Type': 'application/json',
            'Authorization': f'Bearer {api_key}',
            'X-API-Key': api_key,
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:
            status_code = getattr(resp, 'status', 200)
            body_text = resp.read().decode('utf-8', errors='replace')
            if status_code >= 500:
                return 'UNAVAILABLE', {'status_code': status_code}, f"External FSSAI verification API returned HTTP {status_code}."
            try:
                data = json.loads(body_text)
            except Exception as json_err:
                return 'MALFORMED', {'raw_text': body_text[:500]}, f"Verification service returned malformed JSON: {json_err}"
            if not isinstance(data, dict):
                return 'MALFORMED', {'raw': str(data)[:300]}, "Verification service returned unexpected non-object response."
    except (socket.timeout, TimeoutError):
        return 'TIMEOUT', {}, "FSSAI verification service timed out. Please retry or review manually."
    except urllib.error.HTTPError as http_err:
        if http_err.code >= 500 or http_err.code == 429:
            return 'UNAVAILABLE', {'status_code': http_err.code}, f"FSSAI verification service unavailable (HTTP {http_err.code})."
        if http_err.code in (400, 404):
            return 'INACTIVE', {'status_code': http_err.code}, "FSSAI license number not found in external registry."
        return 'UNAVAILABLE', {'status_code': http_err.code}, f"FSSAI verification API error (HTTP {http_err.code})."
    except urllib.error.URLError as url_err:
        if isinstance(getattr(url_err, 'reason', None), (socket.timeout, TimeoutError)):
            return 'TIMEOUT', {}, "FSSAI verification service timed out."
        return 'UNAVAILABLE', {'error': str(url_err.reason)}, f"FSSAI verification service unreachable: {url_err.reason}"
    except Exception as exc:
        return 'UNAVAILABLE', {'error': str(exc)}, f"FSSAI verification service error: {exc}"

    is_valid = data.get('valid', data.get('is_valid'))
    status_str = str(data.get('status') or data.get('license_status') or '').upper()
    if status_str == 'EXPIRED':
        return 'EXPIRED', data, "Official FSSAI license is expired according to verification provider."
    if is_valid is False or status_str in {'INVALID', 'CANCELLED', 'SUSPENDED', 'NOT_FOUND', 'INACTIVE'}:
        return 'INACTIVE', data, data.get('message') or f"Official FSSAI status reported as '{status_str or 'INVALID'}'."
    if is_valid is True or status_str in {'ACTIVE', 'VALID', 'VERIFIED'}:
        return 'ACTIVE', data, "Verified active via external FSSAI API."
    return 'MALFORMED', data, "External FSSAI API response did not include a recognized validity status."


def evaluate_fssai_submission(franchise, actor=None, doc=None):
    """
    Runs full automated pre-verification & external check (when configured) on a Franchise's FSSAI submission.
    NEVER marks a certificate VERIFIED without authoritative confirmation.
    Distinguishes problem statuses from technical service unavailability.
    """
    from .models import DealerDocument

    latest_doc = doc or DealerDocument.objects.filter(
        dealer=franchise,
        document_type='FSSAI_CERTIFICATE'
    ).order_by('-version', '-uploaded_at').first()

    has_number = bool((franchise.fssai_number or '').strip())
    has_file = bool(latest_doc and latest_doc.document_file)

    if not has_number and not has_file:
        reason = "FSSAI license number and certificate document have not been submitted."
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_NOT_SUBMITTED,
            verification_source='Submission Validator',
            verified_by=actor,
            failure_reason=reason,
            action_taken='Missing FSSAI Submission',
            verification_result='NOT_SUBMITTED',
        )
        return FSSAI_STATUS_NOT_SUBMITTED, reason, log

    if not has_number:
        reason = "FSSAI 14-digit license number is missing. Please submit a valid license number."
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_CORRECTION_REQUIRED,
            verification_source='Submission Validator',
            verified_by=actor,
            failure_reason=reason,
            action_taken='Missing FSSAI Number',
            verification_result='CORRECTION_REQUIRED',
        )
        notify_fssai_event(franchise, 'fssai_correction_required', 'FSSAI Correction Required', reason)
        return FSSAI_STATUS_CORRECTION_REQUIRED, reason, log

    if not has_file:
        reason = "FSSAI certificate document file is missing. Please upload the certificate PDF or image."
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_NOT_SUBMITTED,
            verification_source='Submission Validator',
            verified_by=actor,
            failure_reason=reason,
            action_taken='Missing FSSAI Document File',
            verification_result='NOT_SUBMITTED',
        )
        notify_fssai_event(franchise, 'fssai_document_missing', 'FSSAI Certificate Missing', reason)
        return FSSAI_STATUS_NOT_SUBMITTED, reason, log

    # 1. Validate 14-digit format
    is_valid_fmt, fmt_err = validate_fssai_format(franchise.fssai_number)
    if not is_valid_fmt:
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_INVALID,
            verification_source='FSSAI Format Validator',
            verified_by=actor,
            failure_reason=fmt_err,
            action_taken='Invalid FSSAI Number Format',
            verification_result='INVALID_FORMAT',
        )
        notify_fssai_event(franchise, 'fssai_failed', 'Invalid FSSAI Certificate Number', fmt_err)
        return FSSAI_STATUS_INVALID, fmt_err, log

    # 2. Validate uploaded document readability
    is_readable, file_err, file_meta = validate_fssai_document_file(latest_doc)
    if not is_readable:
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_UNREADABLE,
            verification_source='Document Readability Validator',
            verified_by=actor,
            failure_reason=file_err,
            action_taken='Unreadable Certificate File',
            verification_result='DOCUMENT_UNREADABLE',
            raw_provider_response=file_meta,
        )
        notify_fssai_event(franchise, 'fssai_unreadable', 'FSSAI Document Unreadable', file_err)
        return FSSAI_STATUS_UNREADABLE, file_err, log

    # 3. Check duplicate FSSAI across other franchises
    is_dup, existing_fr = check_duplicate_fssai(franchise.fssai_number, current_franchise_id=franchise.id)
    if is_dup:
        reason = (
            f"Duplicate FSSAI number '{franchise.fssai_number}' detected — already linked to "
            f"'{existing_fr.business_name}' (ID #{existing_fr.id}). Escalated for Admin review."
        )
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_UNDER_REVIEW,
            verification_source='Duplicate Compliance Detector',
            verified_by=actor,
            mismatch_reason=reason,
            failure_reason=reason,
            action_taken='Duplicate FSSAI Detected',
            verification_result='DUPLICATE_DETECTED',
        )
        notify_fssai_event(franchise, 'fssai_duplicate', 'Duplicate FSSAI License Detected', reason)
        return FSSAI_STATUS_UNDER_REVIEW, reason, log

    # 4. Check declared expiry date
    if franchise.fssai_expiry_date and franchise.fssai_expiry_date < datetime.date.today():
        reason = (
            f"FSSAI registration expired on {franchise.fssai_expiry_date}. "
            "Please upload a renewed, active FSSAI certificate."
        )
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_EXPIRED,
            verification_source='Expiry Compliance Validator',
            verified_by=actor,
            failure_reason=reason,
            action_taken='Expired FSSAI License',
            verification_result='EXPIRED',
        )
        notify_fssai_event(franchise, 'fssai_expired', 'FSSAI License Expired', reason)
        return FSSAI_STATUS_EXPIRED, reason, log

    # 5. External authoritative verification API (only when configured)
    api_key = os.getenv('FSSAI_VERIFICATION_API_KEY', '').strip()
    api_url = os.getenv('FSSAI_VERIFICATION_API_URL', '').strip()

    if api_key and api_url:
        outcome, payload, msg = call_external_fssai_provider(franchise.fssai_number, api_url, api_key)
        if outcome in {'TIMEOUT', 'UNAVAILABLE'}:
            log = record_fssai_verification(
                franchise=franchise,
                new_status=FSSAI_STATUS_SERVICE_UNAVAILABLE,
                verification_source='External FSSAI API',
                verified_by=actor,
                failure_reason=msg,
                action_taken='External Verification Service Unavailable',
                verification_result=outcome,
                raw_provider_response=payload,
            )
            notify_fssai_event(franchise, 'fssai_service_unavailable', 'FSSAI Verification Service Unavailable', msg, notify_franchise=False)
            return FSSAI_STATUS_SERVICE_UNAVAILABLE, msg, log

        if outcome == 'MALFORMED':
            log = record_fssai_verification(
                franchise=franchise,
                new_status=FSSAI_STATUS_UNDER_REVIEW,
                verification_source='External FSSAI API',
                verified_by=actor,
                failure_reason=msg,
                action_taken='Malformed External API Response',
                verification_result='MALFORMED_RESPONSE',
                raw_provider_response=payload,
            )
            notify_fssai_event(franchise, 'fssai_under_review', 'FSSAI Queued for Manual Review', msg, notify_franchise=False)
            return FSSAI_STATUS_UNDER_REVIEW, msg, log

        if outcome == 'INACTIVE':
            log = record_fssai_verification(
                franchise=franchise,
                new_status=FSSAI_STATUS_INVALID,
                verification_source='External FSSAI API',
                verified_by=actor,
                failure_reason=msg,
                action_taken='External Verification Failed / Inactive',
                verification_result='INVALID_CERTIFICATE',
                raw_provider_response=payload,
            )
            notify_fssai_event(franchise, 'fssai_failed', 'FSSAI Certificate Invalid', msg)
            return FSSAI_STATUS_INVALID, msg, log

        if outcome == 'EXPIRED':
            log = record_fssai_verification(
                franchise=franchise,
                new_status=FSSAI_STATUS_EXPIRED,
                verification_source='External FSSAI API',
                verified_by=actor,
                failure_reason=msg,
                action_taken='External Verification Reported Expired',
                verification_result='EXPIRED',
                raw_provider_response=payload,
            )
            notify_fssai_event(franchise, 'fssai_expired', 'FSSAI License Expired', msg)
            return FSSAI_STATUS_EXPIRED, msg, log

        if outcome == 'ACTIVE':
            official_name = payload.get('business_name') or payload.get('entity_name') or ''
            official_expiry = payload.get('expiry_date') or payload.get('valid_upto')
            if official_expiry:
                try:
                    parsed_exp = datetime.date.fromisoformat(str(official_expiry)[:10])
                    franchise.fssai_expiry_date = parsed_exp
                    franchise.save(update_fields=['fssai_expiry_date'])
                    if parsed_exp < datetime.date.today():
                        exp_reason = f"FSSAI license expired on {parsed_exp} per official registry."
                        log = record_fssai_verification(
                            franchise=franchise,
                            new_status=FSSAI_STATUS_EXPIRED,
                            verification_source='External FSSAI API',
                            verified_by=actor,
                            failure_reason=exp_reason,
                            action_taken='Official Expiry Date Passed',
                            verification_result='EXPIRED',
                            raw_provider_response=payload,
                        )
                        notify_fssai_event(franchise, 'fssai_expired', 'FSSAI License Expired', exp_reason)
                        return FSSAI_STATUS_EXPIRED, exp_reason, log
                except Exception:
                    pass

            matches, mismatch_msg = compare_fssai_details(
                franchise.fssai_business_name or franchise.business_name,
                official_name,
            )
            if not matches:
                log = record_fssai_verification(
                    franchise=franchise,
                    new_status=FSSAI_STATUS_MISMATCH,
                    verification_source='External FSSAI API',
                    verified_by=actor,
                    mismatch_reason=mismatch_msg,
                    failure_reason=mismatch_msg,
                    official_reference=str(payload.get('reference_id', '')),
                    action_taken='Business Details Mismatch',
                    verification_result='BUSINESS_DETAILS_MISMATCH',
                    raw_provider_response=payload,
                )
                notify_fssai_event(franchise, 'fssai_mismatch', 'FSSAI Business Details Mismatch', mismatch_msg)
                return FSSAI_STATUS_MISMATCH, mismatch_msg, log

            log = record_fssai_verification(
                franchise=franchise,
                new_status=FSSAI_STATUS_VERIFIED,
                verification_source='External FSSAI API',
                verified_by=actor,
                official_reference=str(payload.get('reference_id', '')),
                notes='Authoritatively verified via external FSSAI verification provider.',
                action_taken='External Authoritative Verification Passed',
                verification_result='VERIFIED',
                raw_provider_response=payload,
            )
            notify_fssai_event(franchise, 'fssai_verified', 'FSSAI Certificate Verified', f"FSSAI #{franchise.fssai_number} verified successfully.")
            return FSSAI_STATUS_VERIFIED, 'Verified via External FSSAI API', log

    # 6. Honest fallback when no external FoSCoS API key is configured:
    # Format and file readability passed; queue for Admin manual review against FoSCoS.
    reason = (
        "Automated external FoSCoS API is not configured. Format (14 digits) and file readability "
        "passed; queued for Admin manual review against official FoSCoS portal (https://foscos.fssai.gov.in/)."
    )
    log = record_fssai_verification(
        franchise=franchise,
        new_status=FSSAI_STATUS_UNDER_REVIEW,
        verification_source='FoSCoS Review Queue',
        verified_by=actor,
        notes=reason,
        action_taken='Queued for Admin Manual Review',
        verification_result='UNDER_REVIEW',
        raw_provider_response=file_meta,
    )
    notify_fssai_event(
        franchise,
        'fssai_under_review',
        'FSSAI Certificate Ready for Admin Review',
        f"{franchise.business_name} submitted FSSAI #{franchise.fssai_number} (v{latest_doc.version}). {reason}",
        notify_franchise=False,
    )
    return FSSAI_STATUS_UNDER_REVIEW, reason, log


def perform_admin_fssai_action(
    franchise,
    actor,
    action,
    reason='',
    notes='',
    evidence='',
    official_business_name='',
    official_reference='',
    official_expiry_date=None,
    exception_expiry_date=None,
    source='FoSCoS Portal Manual Review (https://foscos.fssai.gov.in/)',
    confirm_authoritative_check=True,
):
    """
    Executes role-gated Admin review actions on a franchise's FSSAI verification.
    Returns (success: bool, status_code_http: int, message: str, log: FSSAIVerificationLog|None)
    """
    from .models import AdminAuditLog, DealerDocument

    if not is_authorized_fssai_admin(actor):
        return False, 403, "Only authorized Admin or Super Admin users can perform FSSAI verification actions.", None

    action_norm = (action or '').strip().lower()
    reason_clean = (reason or '').strip()
    notes_clean = (notes or '').strip()
    evidence_clean = (evidence or '').strip()

    if official_expiry_date:
        try:
            parsed = datetime.date.fromisoformat(str(official_expiry_date)[:10])
            franchise.fssai_expiry_date = parsed
            franchise.save(update_fields=['fssai_expiry_date'])
        except Exception:
            return False, 400, "Invalid official_expiry_date format. Expected YYYY-MM-DD.", None

    if action_norm in {'retry', 'retry_verification'}:
        new_status, msg, log = evaluate_fssai_submission(franchise, actor=actor)
        return True, 200, f"Verification re-run completed. Status: {new_status}. {msg}", log

    if action_norm in {'mark_verified', 'verified'}:
        if not confirm_authoritative_check:
            return False, 400, "Authoritative verification confirmation is required before marking VERIFIED.", None
        is_fmt, fmt_err = validate_fssai_format(franchise.fssai_number)
        if not is_fmt:
            return False, 400, f"Cannot mark VERIFIED: {fmt_err}", None
        latest_doc = DealerDocument.objects.filter(
            dealer=franchise, document_type='FSSAI_CERTIFICATE'
        ).order_by('-version', '-uploaded_at').first()
        is_readable, file_err, _ = validate_fssai_document_file(latest_doc)
        if not is_readable:
            return False, 400, f"Cannot mark VERIFIED: {file_err}", None
        if franchise.fssai_expiry_date and franchise.fssai_expiry_date < datetime.date.today():
            return False, 400, f"Cannot mark VERIFIED: FSSAI license expired on {franchise.fssai_expiry_date}.", None
        if official_business_name:
            matches, mismatch_reason = compare_fssai_details(
                franchise.fssai_business_name or franchise.business_name,
                official_business_name,
            )
            if not matches:
                return False, 400, f"Cannot mark VERIFIED: {mismatch_reason} Use Request Correction or Reject instead.", None

        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_VERIFIED,
            verification_source=source,
            verified_by=actor,
            notes=notes_clean,
            official_reference=official_reference,
            action_taken=f'Admin Marked VERIFIED ({source})',
            verification_result='VERIFIED',
            admin_remarks=notes_clean,
        )
        AdminAuditLog.objects.create(
            actor=actor,
            action='FSSAI_MARK_VERIFIED',
            resource_type='FranchiseProfile',
            resource_id=str(franchise.id),
            changes={'fssai_number': franchise.fssai_number, 'official_reference': official_reference, 'notes': notes_clean},
        )
        notify_fssai_event(
            franchise,
            'fssai_verified',
            'FSSAI Certificate Verified',
            f"Your FSSAI certificate #{franchise.fssai_number} has been verified by Admin.",
            notify_admin=False,
        )
        return True, 200, "FSSAI certificate marked as VERIFIED.", log

    if action_norm in {'request_correction', 'correction_required'}:
        if len(reason_clean) < 5:
            return False, 400, "A clear correction reason (at least 5 characters) is required.", None
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_CORRECTION_REQUIRED,
            verification_source=source,
            verified_by=actor,
            failure_reason=reason_clean,
            notes=notes_clean,
            action_taken='Admin Requested Correction',
            verification_result='CORRECTION_REQUIRED',
            admin_remarks=notes_clean or reason_clean,
        )
        notify_fssai_event(
            franchise,
            'fssai_correction_required',
            'FSSAI Correction Required',
            f"Admin requested correction for FSSAI #{franchise.fssai_number}: {reason_clean}",
            notify_admin=False,
        )
        return True, 200, "Correction requested from franchise.", log

    if action_norm in {'request_reupload', 'reupload_required'}:
        if len(reason_clean) < 5:
            return False, 400, "A clear reason for requesting re-upload is required.", None
        target_status = FSSAI_STATUS_UNREADABLE if 'unreadable' in reason_clean.lower() or 'blur' in reason_clean.lower() else FSSAI_STATUS_CORRECTION_REQUIRED
        log = record_fssai_verification(
            franchise=franchise,
            new_status=target_status,
            verification_source=source,
            verified_by=actor,
            failure_reason=reason_clean,
            notes=notes_clean,
            action_taken='Admin Requested Replacement Upload',
            verification_result=target_status,
            admin_remarks=notes_clean or reason_clean,
        )
        notify_fssai_event(
            franchise,
            'fssai_reupload_requested',
            'FSSAI Certificate Re-upload Required',
            f"Please upload a clearer/valid FSSAI certificate for #{franchise.fssai_number}: {reason_clean}",
            notify_admin=False,
        )
        return True, 200, "Replacement FSSAI certificate upload requested.", log

    if action_norm in {'reject', 'rejected', 'failed'}:
        if len(reason_clean) < 5:
            return False, 400, "A detailed rejection reason (at least 5 characters) is mandatory.", None
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_REJECTED,
            verification_source=source,
            verified_by=actor,
            failure_reason=reason_clean,
            notes=notes_clean,
            action_taken='Admin Rejected FSSAI Certificate',
            verification_result='REJECTED',
            admin_remarks=notes_clean or reason_clean,
        )
        AdminAuditLog.objects.create(
            actor=actor,
            action='FSSAI_REJECTED',
            resource_type='FranchiseProfile',
            resource_id=str(franchise.id),
            changes={'fssai_number': franchise.fssai_number, 'reason': reason_clean},
        )
        notify_fssai_event(
            franchise,
            'fssai_rejected',
            'FSSAI Certificate Rejected',
            f"Your FSSAI certificate was rejected: {reason_clean}",
            notify_admin=False,
        )
        return True, 200, "FSSAI certificate rejected.", log

    if action_norm in {'approve_with_exception', 'exception'}:
        if len(reason_clean) < 5:
            return False, 400, "Controlled manual exception requires a detailed justification reason (at least 5 characters).", None
        if not evidence_clean and not notes_clean and not official_reference:
            return False, 400, "Controlled manual exception requires supporting evidence, remarks, or official reference.", None

        parsed_exc_expiry = None
        if exception_expiry_date:
            try:
                parsed_exc_expiry = datetime.date.fromisoformat(str(exception_expiry_date)[:10])
            except Exception:
                return False, 400, "Invalid exception_expiry_date format. Expected YYYY-MM-DD.", None

        franchise.fssai_exception_approved = True
        franchise.fssai_exception_reason = reason_clean
        franchise.fssai_exception_evidence = evidence_clean or official_reference or notes_clean
        franchise.fssai_exception_expiry_date = parsed_exc_expiry
        franchise.fssai_exception_approved_by = actor
        franchise.fssai_exception_approved_at = timezone.now()
        franchise.save(update_fields=[
            'fssai_exception_approved', 'fssai_exception_reason',
            'fssai_exception_evidence', 'fssai_exception_expiry_date',
            'fssai_exception_approved_by', 'fssai_exception_approved_at',
        ])

        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_APPROVED_WITH_EXCEPTION,
            verification_source=f'Controlled Admin Exception ({actor.username})',
            verified_by=actor,
            notes=notes_clean or reason_clean,
            official_reference=official_reference or evidence_clean,
            action_taken='Admin Granted Controlled Exception',
            verification_result='APPROVED_WITH_EXCEPTION',
            admin_remarks=f"Reason: {reason_clean} | Evidence: {franchise.fssai_exception_evidence}",
        )
        AdminAuditLog.objects.create(
            actor=actor,
            action='FSSAI_CONTROLLED_EXCEPTION_APPROVED',
            resource_type='FranchiseProfile',
            resource_id=str(franchise.id),
            changes={
                'fssai_number': franchise.fssai_number,
                'reason': reason_clean,
                'evidence': franchise.fssai_exception_evidence,
                'exception_expiry_date': str(parsed_exc_expiry) if parsed_exc_expiry else None,
            },
        )
        notify_fssai_event(
            franchise,
            'fssai_exception_approved',
            'FSSAI Temporary Exception Granted',
            f"An Admin granted a controlled FSSAI exception ({reason_clean}). Please complete full verification before expiry.",
            notify_admin=False,
        )
        return True, 200, "Controlled manual exception recorded (distinct from VERIFIED).", log

    if action_norm in {'under_review', 'manual_review_required'}:
        log = record_fssai_verification(
            franchise=franchise,
            new_status=FSSAI_STATUS_UNDER_REVIEW,
            verification_source=source,
            verified_by=actor,
            notes=notes_clean or reason_clean or 'Placed under Admin manual review.',
            action_taken='Admin Marked Under Review',
            verification_result='UNDER_REVIEW',
            admin_remarks=notes_clean or reason_clean,
        )
        return True, 200, "FSSAI status set to UNDER_REVIEW.", log

    if action_norm == 'save_note':
        if not notes_clean and not reason_clean:
            return False, 400, "Note text cannot be empty.", None
        combined = notes_clean or reason_clean
        franchise.fssai_notes = combined
        franchise.save(update_fields=['fssai_notes'])
        from .models import FSSAIVerificationLog, DealerDocument
        latest_doc = DealerDocument.objects.filter(
            dealer=franchise, document_type='FSSAI_CERTIFICATE'
        ).order_by('-version', '-uploaded_at').first()
        log = FSSAIVerificationLog.objects.create(
            franchise=franchise,
            fssai_number=(franchise.fssai_number or '')[:14],
            previous_status=franchise.fssai_verification_status,
            new_status=franchise.fssai_verification_status,
            verification_result='NOTE_ADDED',
            verification_source='Admin Review Note',
            notes=combined,
            admin_remarks=combined,
            verified_by=actor,
            action_taken='Admin Added Review Note',
            document_version=latest_doc.version if latest_doc else 1,
        )
        return True, 200, "Review note saved to audit history.", log

    return False, 400, f"Unsupported FSSAI review action '{action}'.", None


def handle_fssai_replacement_upload(franchise, uploaded_file, actor, fssai_number=None, expiry_date=None):
    """
    Handles replacement FSSAI certificate upload by Franchise or Admin:
    - Validates extension & size before saving
    - Increments document version while preserving all previous versions and logs
    - Resets prior exception approval so the new upload is freshly verified
    - Triggers evaluate_fssai_submission()
    """
    from .models import DealerDocument

    if not uploaded_file:
        return False, 400, "Certificate file is required.", None, None

    ext = os.path.splitext(getattr(uploaded_file, 'name', '') or '')[1].lower()
    if ext not in ALLOWED_FSSAI_EXTENSIONS:
        return False, 400, f"Unsupported file format '{ext}'. Allowed: PDF, JPG, JPEG, PNG, WEBP.", None, None

    if getattr(uploaded_file, 'size', 0) > MAX_FSSAI_FILE_BYTES:
        return False, 400, "File size exceeds maximum 10 MB limit.", None, None

    if fssai_number is not None and str(fssai_number).strip():
        franchise.fssai_number = re.sub(r'\s+', '', str(fssai_number).strip())
    if expiry_date:
        try:
            franchise.fssai_expiry_date = datetime.date.fromisoformat(str(expiry_date)[:10])
        except Exception:
            return False, 400, "Invalid expiry_date format. Expected YYYY-MM-DD.", None, None

    # Clear exception flags when new certificate is uploaded
    franchise.fssai_exception_approved = False
    franchise.fssai_exception_reason = ''
    franchise.fssai_exception_evidence = ''
    franchise.fssai_exception_expiry_date = None
    franchise.save()

    latest_doc = DealerDocument.objects.filter(
        dealer=franchise, document_type='FSSAI_CERTIFICATE'
    ).order_by('-version', '-uploaded_at').first()
    new_version = (latest_doc.version + 1) if latest_doc else 1

    new_doc = DealerDocument.objects.create(
        dealer=franchise,
        document_type='FSSAI_CERTIFICATE',
        document_number=franchise.fssai_number or '',
        document_file=uploaded_file,
        version=new_version,
        verification_status='PENDING',
        uploaded_by=actor,
    )

    new_status, msg, log = evaluate_fssai_submission(franchise, actor=actor, doc=new_doc)
    notify_fssai_event(
        franchise,
        'fssai_reuploaded',
        'Replacement FSSAI Certificate Uploaded',
        f"{franchise.business_name} uploaded replacement FSSAI certificate v{new_version}. Current status: {new_status}.",
        notify_admin=True,
        notify_franchise=False,
    )
    return True, 201, msg, new_doc, log


def validate_franchise_fssai_for_activation(franchise, actor=None, override_reason=''):
    """
    Authoritative regulatory validation for franchise approval / activation.
    Returns: (is_eligible: bool, error_message: str, error_code: str)
    """
    from .models import DealerDocument

    fssai_doc = DealerDocument.objects.filter(
        dealer=franchise,
        document_type='FSSAI_CERTIFICATE'
    ).order_by('-version', '-uploaded_at').first()

    fssai_status = (franchise.fssai_verification_status or FSSAI_STATUS_PENDING).upper()

    # Controlled exception path already granted and not expired
    if fssai_status == FSSAI_STATUS_APPROVED_WITH_EXCEPTION and franchise.fssai_exception_approved:
        if franchise.fssai_exception_expiry_date and franchise.fssai_exception_expiry_date < datetime.date.today():
            return (
                False,
                f"Cannot approve Franchise: Controlled FSSAI exception expired on {franchise.fssai_exception_expiry_date}.",
                "FSSAI_EXCEPTION_EXPIRED",
            )
        return True, "Approved under controlled FSSAI exception.", ""

    # Strictly verified path
    if fssai_status == FSSAI_STATUS_VERIFIED:
        if not fssai_doc or not fssai_doc.document_file:
            return False, "Cannot approve Franchise: Verified status missing FSSAI certificate file.", "FSSAI_DOCUMENT_MISSING"
        if franchise.fssai_expiry_date and franchise.fssai_expiry_date < datetime.date.today():
            return (
                False,
                f"Cannot approve Franchise: FSSAI registration is EXPIRED (Validity ended: {franchise.fssai_expiry_date}).",
                "FSSAI_REGISTRATION_EXPIRED",
            )
        return True, "", ""

    # Any non-verified status blocks activation unless authorized Admin supplies override_reason
    if override_reason and len(override_reason.strip()) >= 5 and is_authorized_fssai_admin(actor):
        return True, "Approved with controlled administrator FSSAI exception.", ""

    if not fssai_doc or not fssai_doc.document_file:
        return (
            False,
            "Cannot approve Franchise: Missing required FSSAI registration document.",
            "FSSAI_DOCUMENT_MISSING",
        )

    return (
        False,
        f"Cannot approve Franchise: FSSAI verification status is '{fssai_status}'. "
        "An active VERIFIED FSSAI license or controlled Admin exception is required before activation.",
        f"FSSAI_{fssai_status}",
    )
