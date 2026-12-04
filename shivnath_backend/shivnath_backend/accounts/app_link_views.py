import os
from django.http import HttpResponse, JsonResponse
from django.shortcuts import redirect
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import AppDistributionConfig


def assetlinks_json_view(request):
    """
    Serves /.well-known/assetlinks.json for Android App Links verification.
    Reads fingerprints from AppDistributionConfig or ANDROID_APP_SHA256_FINGERPRINTS env.
    """
    cfg = AppDistributionConfig.get_active()
    raw_fps = (cfg.sha256_fingerprints or os.environ.get('ANDROID_APP_SHA256_FINGERPRINTS', '')).strip()
    fingerprints = [fp.strip() for fp in raw_fps.split(',') if fp.strip()]

    payload = [
        {
            'relation': ['delegate_permission/common.handle_all_urls'],
            'target': {
                'namespace': 'android_app',
                'package_name': cfg.android_package_name or 'com.shivnath.waterwala',
                'sha256_cert_fingerprints': fingerprints,
            },
        }
    ]
    return JsonResponse(payload, safe=False, json_dumps_params={'indent': 2})


def official_app_redirect_view(request):
    """
    Public /app endpoint encoded in the official Water Wala QR code.
    - When Water Wala is installed and App Links are verified, Android opens the app directly.
    - When not installed (or opened in browser), redirects immediately to Google Play Store.
    """
    cfg = AppDistributionConfig.get_active()
    play_url = cfg.play_store_url or 'https://play.google.com/store/apps/details?id=com.shivnath.waterwala'
    if request.GET.get('format') == 'html':
        html = f"""<!doctype html>
<html><head><meta charset="utf-8"><title>Open Water Wala App</title>
<meta http-equiv="refresh" content="0;url={play_url}">
</head><body style="font-family:sans-serif;text-align:center;padding:40px;">
<h2>Redirecting to Water Wala on Google Play...</h2>
<p><a href="{play_url}">Tap here if not redirected automatically</a></p>
</body></html>"""
        return HttpResponse(html, content_type='text/html')
    return redirect(play_url)


class AppQRConfigAPIView(APIView):
    """GET/PUT central official App QR destination & Android App Links config."""
    permission_classes = [IsAuthenticated]

    def _serialize(self, cfg):
        return {
            'app_link_url': cfg.app_link_url,
            'play_store_url': cfg.play_store_url,
            'android_package_name': cfg.android_package_name,
            'sha256_fingerprints': cfg.sha256_fingerprints,
            'assetlinks_url': '/.well-known/assetlinks.json',
            'updated_at': cfg.updated_at.isoformat() if cfg.updated_at else None,
        }

    def get(self, request):
        return Response({'success': True, 'config': self._serialize(AppDistributionConfig.get_active())})

    def put(self, request):
        prof = getattr(request.user, 'profile', None)
        if not (request.user.is_superuser or (prof and prof.role in ('super_admin', 'admin'))):
            return Response({'success': False, 'message': 'Admin permission required.'}, status=status.HTTP_403_FORBIDDEN)

        cfg = AppDistributionConfig.get_active()
        for field in ('app_link_url', 'play_store_url', 'android_package_name', 'sha256_fingerprints'):
            if field in request.data and request.data[field] is not None:
                val = str(request.data[field]).strip()
                if field in ('app_link_url', 'play_store_url') and val and not val.startswith('https://'):
                    return Response({'success': False, 'message': f'{field} must use HTTPS.'}, status=status.HTTP_400_BAD_REQUEST)
                setattr(cfg, field, val)
        cfg.save()
        return Response({'success': True, 'config': self._serialize(cfg)})
