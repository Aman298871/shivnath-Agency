<?php
// contact.php - Complete Contact Page with CRM Lead Integration, Google Maps & WhatsApp
include 'header.php';

// Configurable Django CRM Public Lead Capture API URL (uses SHIVNATH_CRM_API_URL env var or defaults to production API)
$crm_api_url = getenv('SHIVNATH_CRM_API_URL') ?: 'https://api.shivnathagencies.com/api/leads/public/';

$form_submitted = false;
$form_error = '';
$lead_ref = '';
$name = $email = $phone = $inquiry = $message = '';
$whatsapp_url = '';

if ($_SERVER['REQUEST_METHOD'] == 'POST') {
    $name = trim($_POST['name'] ?? '');
    $email = trim($_POST['email'] ?? '');
    $phone = trim($_POST['phone'] ?? '');
    $inquiry = trim($_POST['inquiry'] ?? '');
    $message = trim($_POST['msg'] ?? '');
    $idempotency_key = trim($_POST['idempotency_key'] ?? '');
    $website_hp = trim($_POST['website_hp'] ?? '');

    if ($website_hp !== '') {
        $form_error = 'Invalid submission.';
    } else {
        $payload = json_encode([
            'source' => 'WEBSITE',
            'name' => $name,
            'email' => $email,
            'phone' => $phone,
            'inquiry_type' => $inquiry ?: 'General Query',
            'notes' => $message,
            'website_page' => 'contact.php',
            'idempotency_key' => $idempotency_key,
        ]);

        if (function_exists('curl_init')) {
            $ch = curl_init($crm_api_url);
            curl_setopt($ch, CURLOPT_RETURNTRANSFER, true);
            curl_setopt($ch, CURLOPT_POST, true);
            curl_setopt($ch, CURLOPT_HTTPHEADER, ['Content-Type: application/json', 'Accept: application/json']);
            curl_setopt($ch, CURLOPT_POSTFIELDS, $payload);
            curl_setopt($ch, CURLOPT_TIMEOUT, 10);
            $resp_body = curl_exec($ch);
            $http_code = curl_getinfo($ch, CURLINFO_HTTP_CODE);
            $curl_err = curl_error($ch);
            curl_close($ch);

            if ($curl_err) {
                $form_error = 'Unable to reach our enquiry server right now. Please try again or contact us on WhatsApp.';
            } else {
                $decoded = json_decode($resp_body, true);
                if ($http_code >= 200 && $http_code < 300 && !empty($decoded['success'])) {
                    $form_submitted = true;
                    $lead_ref = $decoded['lead']['lead_number'] ?? ('#' . ($decoded['lead']['id'] ?? ''));
                } else {
                    $form_error = $decoded['message'] ?? 'Could not submit enquiry. Please check your details and try again.';
                }
            }
        } else {
            $ctx = stream_context_create([
                'http' => [
                    'method' => 'POST',
                    'header' => "Content-Type: application/json\r\nAccept: application/json\r\n",
                    'content' => $payload,
                    'timeout' => 10,
                    'ignore_errors' => true,
                ]
            ]);
            $resp_body = @file_get_contents($crm_api_url, false, $ctx);
            $decoded = $resp_body ? json_decode($resp_body, true) : null;
            if (!empty($decoded['success'])) {
                $form_submitted = true;
                $lead_ref = $decoded['lead']['lead_number'] ?? ('#' . ($decoded['lead']['id'] ?? ''));
            } else {
                $form_error = $decoded['message'] ?? 'Could not submit enquiry. Please check your details and try again.';
            }
        }
    }

    // Prepare optional WhatsApp message
    $whatsapp_msg = "New Inquiry from Website%0A%0A";
    $whatsapp_msg .= "*Name:* " . rawurlencode($name) . "%0A";
    $whatsapp_msg .= "*Email:* " . rawurlencode($email) . "%0A";
    $whatsapp_msg .= "*Phone:* " . rawurlencode($phone) . "%0A";
    $whatsapp_msg .= "*Inquiry Type:* " . rawurlencode($inquiry) . "%0A";
    $whatsapp_msg .= "*Message:* " . rawurlencode($message) . "%0A%0A";
    $whatsapp_msg .= "Sent from Shivnath Agency Website";
    $whatsapp_number = "918966925257";
    $whatsapp_url = "https://wa.me/$whatsapp_number?text=$whatsapp_msg";
}
?>

<div class="contact-page">
    <div class="container">
        <!-- Page Header -->
        <div class="contact-header">
            <h1>Contact <span>Us</span></h1>
            <p>Get in touch with us for inquiries, bulk orders, or custom labeling requirements</p>
        </div>

        <div class="contact-wrapper">
            <!-- Left Side - Contact Info -->
            <div class="contact-info-side">
                <div class="info-card">
                    <div class="info-icon">
                        <i class="fas fa-map-marker-alt"></i>
                    </div>
                    <div class="info-details">
                        <h3>Visit Us</h3>
                        <p>Ekta Nagar, Pragati Nagar, LIC Colony, Near Mowa Thana, Raipur, Chhattisgarh.</p>
                    </div>
                </div>

                <div class="info-card">
                    <div class="info-icon">
                        <i class="fas fa-phone-alt"></i>
                    </div>
                    <div class="info-details">
                        <h3>Call Us</h3>
                        <p><a href="tel:+918966925257">+91 8966925257</a><br>
                        <a href="tel:+919111159212">+91 9111159212</a></p>
                    </div>
                </div>

                <div class="info-card">
                    <div class="info-icon">
                        <i class="fas fa-envelope"></i>
                    </div>
                    <div class="info-details">
                        <h3>Email Us</h3>
                        <p><a href="mailto:bhoomiwater@carelogistics.in">bhoomiwater@carelogistics.in</a></p>
                    </div>
                </div>

                <div class="info-card">
                    <div class="info-icon">
                        <i class="fas fa-clock"></i>
                    </div>
                    <div class="info-details">
                        <h3>Business Hours</h3>
                        <p>Monday - Saturday: 9:00 AM - 7:00 PM<br>Sunday: Closed</p>
                    </div>
                </div>
            </div>

            <!-- Right Side - Contact Form -->
            <div class="contact-form-side">
                <div class="form-card">
                    <h3><i class="fas fa-paper-plane"></i> Send us a Message</h3>
                    
                    <div id="crmFeedbackArea">
                    <?php if ($form_submitted): ?>
                        <div class="success-message">
                            <i class="fas fa-check-circle"></i> Thank you! Your enquiry has been received by our team<?php echo $lead_ref ? ' (Ref: ' . htmlspecialchars($lead_ref) . ')' : ''; ?>.
                            <?php if ($whatsapp_url): ?>
                            <div class="whatsapp-redirect" style="margin-top: 10px;">
                                <a href="<?php echo htmlspecialchars($whatsapp_url); ?>" target="_blank" rel="noopener" class="whatsapp-btn">
                                    <i class="fab fa-whatsapp"></i> Optional: Also Chat on WhatsApp
                                </a>
                            </div>
                            <?php endif; ?>
                        </div>
                    <?php elseif ($form_error): ?>
                        <div class="error-message" style="background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:14px;">
                            <i class="fas fa-exclamation-circle"></i> <?php echo htmlspecialchars($form_error); ?>
                        </div>
                    <?php endif; ?>
                    </div>
                    
                    <form class="contact-form" action="" method="POST" id="contactForm" data-api-url="<?php echo htmlspecialchars($crm_api_url); ?>">
                        <input type="text" name="website_hp" value="" style="display:none" tabindex="-1" autocomplete="off">
                        <input type="hidden" name="idempotency_key" id="idempotencyKey" value="">
                        <div class="form-row">
                            <div class="form-group">
                                <input type="text" name="name" placeholder="Your Full Name *" required value="<?php echo htmlspecialchars($name); ?>">
                            </div>
                            <div class="form-group">
                                <input type="email" name="email" placeholder="Email Address" value="<?php echo htmlspecialchars($email); ?>">
                            </div>
                        </div>
                        <div class="form-row">
                            <div class="form-group">
                                <input type="tel" name="phone" placeholder="Mobile Number (10 digits) *" required value="<?php echo htmlspecialchars($phone); ?>">
                            </div>
                            <div class="form-group">
                                <select name="inquiry">
                                    <option value="">Select Inquiry Type</option>
                                    <option value="Bulk Order" <?php echo $inquiry == 'Bulk Order' ? 'selected' : ''; ?>>Bulk Order</option>
                                    <option value="Custom Labeling" <?php echo $inquiry == 'Custom Labeling' ? 'selected' : ''; ?>>Custom Labeling</option>
                                    <option value="Franchise / Partnership" <?php echo $inquiry == 'Franchise / Partnership' ? 'selected' : ''; ?>>Franchise / Partnership</option>
                                    <option value="General Query" <?php echo $inquiry == 'General Query' ? 'selected' : ''; ?>>General Query</option>
                                </select>
                            </div>
                        </div>
                        <div class="form-group">
                            <textarea name="msg" rows="5" placeholder="Your Message / Requirements (quantity, bottle size, etc.)"><?php echo htmlspecialchars($message); ?></textarea>
                        </div>
                        <button type="submit" class="submit-btn" id="contactSubmitBtn">
                            <i class="fas fa-paper-plane"></i> Send Message
                        </button>
                        <p class="form-note"><i class="fas fa-lock"></i> Your enquiry is sent directly to the Shivnath Agencies team.</p>
                    </form>
                    <script>
                    (function() {
                        const form = document.getElementById('contactForm');
                        const btn = document.getElementById('contactSubmitBtn');
                        const feedback = document.getElementById('crmFeedbackArea');
                        const idemInput = document.getElementById('idempotencyKey');
                        if (!form || !btn || !feedback) return;

                        function genKey() {
                            return 'web_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10);
                        }
                        idemInput.value = genKey();

                        form.addEventListener('submit', async function(e) {
                            e.preventDefault();
                            const apiUrl = form.getAttribute('data-api-url');
                            const fd = new FormData(form);
                            const name = String(fd.get('name') || '').trim();
                            const phone = String(fd.get('phone') || '').trim();
                            const email = String(fd.get('email') || '').trim();
                            const inquiry = String(fd.get('inquiry') || '').trim();
                            const msg = String(fd.get('msg') || '').trim();

                            if (name.length < 2) {
                                feedback.innerHTML = '<div class="error-message" style="background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:14px;">Please enter your full name (at least 2 characters).</div>';
                                return;
                            }

                            btn.disabled = true;
                            const origHtml = btn.innerHTML;
                            btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Sending...';
                            feedback.innerHTML = '';

                            try {
                                const res = await fetch(apiUrl, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                                    body: JSON.stringify({
                                        source: 'WEBSITE',
                                        name: name,
                                        email: email,
                                        phone: phone,
                                        inquiry_type: inquiry || 'General Query',
                                        notes: msg,
                                        website_page: 'contact.php',
                                        idempotency_key: idemInput.value,
                                        website_hp: String(fd.get('website_hp') || ''),
                                    }),
                                });
                                const data = await res.json().catch(() => ({}));
                                if (res.ok && data.success) {
                                    const ref = data.lead && (data.lead.lead_number || ('#' + data.lead.id)) ? ' (Ref: ' + (data.lead.lead_number || ('#' + data.lead.id)) + ')' : '';
                                    const waText = encodeURIComponent(
                                        'New Inquiry from Website\n\n' +
                                        '*Name:* ' + name + '\n' +
                                        '*Email:* ' + email + '\n' +
                                        '*Phone:* ' + phone + '\n' +
                                        '*Inquiry Type:* ' + (inquiry || 'General Query') + '\n' +
                                        '*Message:* ' + msg + '\n\n' +
                                        'Sent from Shivnath Agency Website'
                                    );
                                    const waUrl = 'https://wa.me/918966925257?text=' + waText;
                                    feedback.innerHTML = '<div class="success-message"><i class="fas fa-check-circle"></i> Thank you! Your enquiry has been sent to our team' + ref + '. We will contact you shortly.<div class="whatsapp-redirect" style="margin-top:10px;"><a href="' + waUrl + '" target="_blank" rel="noopener" class="whatsapp-btn"><i class="fab fa-whatsapp"></i> Optional: Also Chat on WhatsApp</a></div></div>';
                                    form.reset();
                                    idemInput.value = genKey();
                                } else {
                                    feedback.innerHTML = '<div class="error-message" style="background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:14px;"><i class="fas fa-exclamation-circle"></i> ' + (data.message || 'Could not submit enquiry. Please check your details.') + '</div>';
                                }
                            } catch (err) {
                                feedback.innerHTML = '<div class="error-message" style="background:#fef2f2;color:#b91c1c;border:1px solid #fecaca;padding:12px 14px;border-radius:10px;margin-bottom:14px;font-size:14px;"><i class="fas fa-exclamation-circle"></i> Network error submitting enquiry. Please try again.</div>';
                            } finally {
                                btn.disabled = false;
                                btn.innerHTML = origHtml;
                            }
                        });
                    })();
                    </script>
                </div>
            </div>
        </div>

        <!-- Google Maps Section -->
        <div class="map-section">
            <h3><i class="fas fa-map-marked-alt"></i> Find Us Here</h3>
            <div class="map-container">
                <iframe 
                    src="https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3719.234567890123!2d81.6333!3d21.2514!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3a28dd8e1b1b1b1b%3A0x1b1b1b1b1b1b1b1b!2sRamkrishna%20Hospital%2C%20Pachpedi%20Naka%2C%20Raipur!5e0!3m2!1sen!2sin!4v1700000000000!5m2!1sen!2sin" 
                    width="100%" 
                    height="100%" 
                    style="border:0;" 
                    allowfullscreen="" 
                    loading="lazy" 
                    referrerpolicy="no-referrer-when-downgrade">
                </iframe>
            </div>
        </div>

        <!-- Urgent Contact Banner -->
        <div class="urgent-banner">
            <div class="urgent-content">
                <i class="fas fa-truck-fast"></i>
                <div>
                    <h4>Need Urgent Bulk Order?</h4>
                    <p>Call us directly for instant support</p>
                </div>
                <a href="tel:+919111159212" class="urgent-call-btn">
                    <i class="fas fa-phone-alt"></i> Call Now
                </a>
                <a href="https://wa.me/918969925257" target="_blank" class="urgent-wa-btn">
                    <i class="fab fa-whatsapp"></i> WhatsApp
                </a>
            </div>
        </div>
    </div>
</div>

<style>
/* Contact Page CSS - Professional & Responsive */
.contact-page {
    padding: 60px 0;
    background: #f8fafc;
    min-height: calc(100vh - 200px);
}

.contact-header {
    text-align: center;
    margin-bottom: 50px;
}

.contact-header h1 {
    font-size: 2.5rem;
    color: #1e293b;
    margin-bottom: 12px;
}

.contact-header h1 span {
    color: #0f3b5f;
}

.contact-header p {
    color: #64748b;
    font-size: 1.1rem;
    max-width: 600px;
    margin: 0 auto;
}

/* Contact Wrapper */
.contact-wrapper {
    display: grid;
    grid-template-columns: 1fr 1.2fr;
    gap: 40px;
    margin-bottom: 50px;
}

/* Contact Info Side */
.contact-info-side {
    background: white;
    border-radius: 24px;
    padding: 30px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.08);
}

.info-card {
    display: flex;
    align-items: flex-start;
    gap: 18px;
    padding: 18px 0;
    border-bottom: 1px solid #e2e8f0;
}

.info-card:last-child {
    border-bottom: none;
}

.info-icon {
    width: 50px;
    height: 50px;
    background: rgba(0,102,255,0.1);
    border-radius: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
}

.info-icon i {
    font-size: 1.3rem;
    color: #0f3b5f;
}

.info-details h3 {
    font-size: 1rem;
    color: #64748b;
    margin-bottom: 5px;
    font-weight: 500;
}

.info-details p, .info-details a {
    color: #1e293b;
    text-decoration: none;
    font-weight: 500;
    line-height: 1.5;
}

.info-details a:hover {
    color: #0f3b5f;
}

/* Service Points */
/*

/* Form Side */
.contact-form-side {
    background: white;
    border-radius: 24px;
    padding: 30px;
    box-shadow: 0 4px 20px rgba(0,0,0,0.08);
}

.form-card h3 {
    font-size: 1.3rem;
    color: #1e293b;
    margin-bottom: 25px;
}

.form-card h3 i {
    color: #0f3b5f;
    margin-right: 10px;
}

.contact-form {
    display: flex;
    flex-direction: column;
    gap: 18px;
}

.form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
}

.form-group {
    width: 100%;
}

.form-group input,
.form-group select,
.form-group textarea {
    width: 100%;
    padding: 14px 16px;
    border: 1.5px solid #e2e8f0;
    border-radius: 12px;
    font-family: 'Inter', sans-serif;
    font-size: 0.95rem;
    transition: all 0.3s ease;
    background: white;
}

.form-group input:focus,
.form-group select:focus,
.form-group textarea:focus {
    outline: none;
    border-color: #0f3b5f;
    box-shadow: 0 0 0 3px rgba(0,102,255,0.1);
}

.form-group textarea {
    resize: vertical;
}

.submit-btn {
    background: #25D366;
    color: white;
    border: none;
    padding: 14px 28px;
    border-radius: 50px;
    font-size: 1rem;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.3s ease;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
}

.submit-btn:hover {
    background: #128C7E;
    transform: translateY(-2px);
}

.form-note {
    font-size: 0.75rem;
    color: #94a3b8;
    text-align: center;
    margin-top: 10px;
}

.form-note i {
    margin-right: 5px;
}

/* Success Message */
.success-message {
    background: #d4edda;
    color: #155724;
    padding: 15px;
    border-radius: 12px;
    margin-bottom: 20px;
    text-align: center;
}

.success-message i {
    font-size: 1.2rem;
    margin-right: 8px;
}

.whatsapp-redirect {
    margin-top: 10px;
}

.whatsapp-redirect p {
    font-size: 0.8rem;
    margin-bottom: 8px;
}

.whatsapp-btn {
    display: inline-block;
    background: #25D366;
    color: white;
    padding: 8px 16px;
    border-radius: 30px;
    font-size: 0.8rem;
    text-decoration: none;
}

/* Map Section */
.map-section {
    margin: 50px 0;
}

.map-section h3 {
    font-size: 1.2rem;
    color: #1e293b;
    margin-bottom: 20px;
}

.map-section h3 i {
    color: #0f3b5f;
    margin-right: 8px;
}

.map-container {
    width: 100%;
    height: 400px;
    border-radius: 20px;
    overflow: hidden;
    box-shadow: 0 4px 20px rgba(0,0,0,0.1);
}

.map-container iframe {
    width: 100%;
    height: 100%;
}

/* Urgent Banner */
.urgent-banner {
    background: linear-gradient(135deg, #0a2c46, #0f3b5f);
    border-radius: 20px;
    padding: 25px 30px;
    margin-top: 30px;
}

.urgent-content {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 15px;
}

.urgent-content i:first-child {
    font-size: 2.5rem;
    color: #d4af37;
}

.urgent-content div {
    flex: 1;
}

.urgent-content h4 {
    color: white;
    font-size: 1.1rem;
    margin-bottom: 5px;
}

.urgent-content p {
    color: rgba(255,255,255,0.8);
    font-size: 0.85rem;
}

.urgent-call-btn, .urgent-wa-btn {
    padding: 10px 24px;
    border-radius: 40px;
    text-decoration: none;
    font-weight: 600;
    font-size: 0.9rem;
    display: inline-flex;
    align-items: center;
    gap: 8px;
}

.urgent-call-btn {
    background: #0f3b5f;
    color: white;
}

.urgent-call-btn:hover {
    background: #0044cc;
}

.urgent-wa-btn {
    background: #25D366;
    color: white;
}

.urgent-wa-btn:hover {
    background: #128C7E;
}

/* Responsive */
@media (max-width: 1024px) {
    .contact-wrapper {
        grid-template-columns: 1fr;
        gap: 30px;
    }
}

@media (max-width: 768px) {
    .contact-page {
        padding: 40px 0;
    }
    
    .contact-header h1 {
        font-size: 2rem;
    }
    
    .form-row {
        grid-template-columns: 1fr;
        gap: 15px;
    }
    
    .map-container {
        height: 300px;
    }
    
    .urgent-content {
        flex-direction: column;
        text-align: center;
    }
    
    .info-card {
        gap: 12px;
    }
    
    .info-icon {
        width: 40px;
        height: 40px;
    }
}

@media (max-width: 480px) {
    .contact-page {
        padding: 30px 0;
    }
    
    .contact-header h1 {
        font-size: 1.6rem;
    }
    
    .contact-info-side, .contact-form-side {
        padding: 20px;
    }
    
    .map-container {
        height: 250px;
    }
    
    .urgent-call-btn, .urgent-wa-btn {
        padding: 8px 18px;
        font-size: 0.8rem;
    }
}
</style>

<?php include 'footer.php'; ?>