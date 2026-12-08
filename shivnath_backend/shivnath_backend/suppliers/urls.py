from django.urls import path

from .views import (
    SupplierListCreateView,
    SupplierDetailView,
    SupplierStatsView,
    PurchaseOrderListCreateView,
    PurchaseOrderStatusView,
    PurchaseOrderReceiveView,
    PurchaseOrderPaymentView,
    SupplierLedgerView,
)

urlpatterns = [
    path("", SupplierListCreateView.as_view()),
    path("stats/", SupplierStatsView.as_view()),
    path("purchase-orders/", PurchaseOrderListCreateView.as_view()),
    path("purchase-orders/<int:pk>/status/", PurchaseOrderStatusView.as_view()),
    path("purchase-orders/<int:pk>/receive/", PurchaseOrderReceiveView.as_view()),
    path("purchase-orders/<int:pk>/payments/", PurchaseOrderPaymentView.as_view()),
    path("<int:pk>/ledger/", SupplierLedgerView.as_view()),
    path("<int:pk>/", SupplierDetailView.as_view()),
]