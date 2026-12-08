from django.urls import path
from .views import (
    ChatView,
    ChatbotOptionListView,
    AdminChatbotOptionListView,
    AdminChatbotOptionDetailView,
    QuotationListCreateView,
    QuotationDetailView,
    QuotationReviseView,
    QuotationConvertToOrderView,
    FranchiseQuotationActionView,
    QuotationPDFDownloadView,
    AdminChatConversationsView,
    AdminChatConversationDetailView,
)

urlpatterns = [
    path('', ChatView.as_view(), name='chat-api'),
    path('message/', ChatView.as_view(), name='chat-message'),
    path('options/', ChatbotOptionListView.as_view(), name='chatbot-options'),
    path('admin/options/', AdminChatbotOptionListView.as_view(), name='admin-chatbot-options'),
    path('admin/options/<int:pk>/', AdminChatbotOptionDetailView.as_view(), name='admin-chatbot-option-detail'),
    path('quotations/', QuotationListCreateView.as_view(), name='quotations-list-create'),
    path('quotations/<int:pk>/', QuotationDetailView.as_view(), name='quotation-detail'),
    path('quotations/<int:pk>/revise/', QuotationReviseView.as_view(), name='quotation-revise'),
    path('quotations/<int:pk>/convert-to-order/', QuotationConvertToOrderView.as_view(), name='quotation-convert-to-order'),
    path('quotations/<int:pk>/action/', FranchiseQuotationActionView.as_view(), name='quotation-franchise-action'),
    path('quotations/<int:pk>/pdf/', QuotationPDFDownloadView.as_view(), name='quotation-pdf-download-id'),
    path('quotations/pdf/', QuotationPDFDownloadView.as_view(), name='quotation-pdf-download-default'),
    path('admin/conversations/', AdminChatConversationsView.as_view(), name='admin-chat-conversations'),
    path('admin/conversations/<int:session_id>/', AdminChatConversationDetailView.as_view(), name='admin-chat-conversation-detail'),
]
