import io
import re
from datetime import datetime
from decimal import Decimal


# Standard Adobe Helvetica Type1 advance widths (per 1000 font units) for accurate wrapping & right-alignment
_HELVETICA_WIDTHS = {
    ' ': 278, '!': 278, '"': 355, '#': 556, '$': 556, '%': 889, '&': 667, "'": 191,
    '(': 333, ')': 333, '*': 389, '+': 584, ',': 278, '-': 333, '.': 278, '/': 278,
    '0': 556, '1': 556, '2': 556, '3': 556, '4': 556, '5': 556, '6': 556, '7': 556,
    '8': 556, '9': 556, ':': 278, ';': 278, '<': 584, '=': 584, '>': 584, '?': 556,
    '@': 1015, 'A': 667, 'B': 667, 'C': 722, 'D': 722, 'E': 667, 'F': 611, 'G': 778,
    'H': 722, 'I': 278, 'J': 500, 'K': 667, 'L': 556, 'M': 833, 'N': 722, 'O': 778,
    'P': 667, 'Q': 778, 'R': 722, 'S': 667, 'T': 611, 'U': 722, 'V': 667, 'W': 944,
    'X': 667, 'Y': 667, 'Z': 611, '[': 278, '\\': 278, ']': 278, '^': 469, '_': 556,
    '`': 333, 'a': 556, 'b': 556, 'c': 500, 'd': 556, 'e': 556, 'f': 278, 'g': 556,
    'h': 556, 'i': 222, 'j': 222, 'k': 500, 'l': 222, 'm': 833, 'n': 556, 'o': 556,
    'p': 556, 'q': 556, 'r': 333, 's': 500, 't': 278, 'u': 556, 'v': 500, 'w': 722,
    'x': 500, 'y': 500, 'z': 500, '{': 334, '|': 260, '}': 334, '~': 584,
}


def _san(val):
    if val is None:
        return ''
    s = str(val).replace('\u20b9', 'INR ').replace('\u2013', '-').replace('\u2014', '-').replace('\u2022', '-')
    s = re.sub(r'\s+', ' ', s)
    return re.sub(r'[^\x20-\x7E]', ' ', s).strip()


def _esc(s):
    return _san(s).replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')


def _text_width(text, font_size=9.0, bold=False):
    s = _san(text)
    if not s:
        return 0.0
    total = sum(_HELVETICA_WIDTHS.get(ch, 556) for ch in s)
    factor = 1.07 if bold else 1.0
    return (total * factor * font_size) / 1000.0


def _wrap_to_width(text, max_width_pt, font_size=9.0, bold=False):
    s = _san(text)
    if not s:
        return ['']
    words = s.split(' ')
    lines = []
    cur = ''
    for w in words:
        # Break overlong tokens (SKUs/codes) cleanly if wider than column
        if _text_width(w, font_size, bold) > max_width_pt:
            if cur:
                lines.append(cur)
                cur = ''
            chunk = ''
            for ch in w:
                if _text_width(chunk + ch, font_size, bold) <= max_width_pt:
                    chunk += ch
                else:
                    if chunk:
                        lines.append(chunk)
                    chunk = ch
            cur = chunk
            continue
        cand = f"{cur} {w}".strip() if cur else w
        if _text_width(cand, font_size, bold) <= max_width_pt:
            cur = cand
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines or ['']


def _fmt_rate(val):
    d = Decimal(str(val or '0'))
    s = f"{d.quantize(Decimal('0.01'))}"
    if '.' in s:
        s = s.rstrip('0').rstrip('.')
    return s


def _fmt_money(val):
    try:
        num = float(val or 0.0)
    except Exception:
        num = 0.0
    return f"{num:,.2f}"


class _PDFPageCanvas:
    """Multi-page A4 (595x842) PDF-1.4 writer with crisp tables, wrapping, and zero overlaps."""
    PAGE_W = 595.0
    PAGE_H = 842.0
    MARGIN_L = 36.0
    MARGIN_R = 559.0
    PRINT_W = MARGIN_R - MARGIN_L
    BOTTOM_LIMIT = 46.0

    def __init__(self):
        self.pages = [[]]
        self.y = 806.0

    @property
    def cur(self):
        return self.pages[-1]

    def new_page(self, continuation_header_fn=None):
        self.pages.append([])
        self.y = 806.0
        if continuation_header_fn:
            continuation_header_fn(self)

    def ensure_space(self, needed_h, continuation_header_fn=None):
        if self.y - needed_h < self.BOTTOM_LIMIT:
            self.new_page(continuation_header_fn)
            return True
        return False

    def rect(self, x, y_bottom, w, h, fill_rgb=None, stroke_rgb=None, line_w=0.6):
        cmds = []
        if fill_rgb:
            r, g, b = fill_rgb
            cmds.append(f"{r:.3f} {g:.3f} {b:.3f} rg {x:.2f} {y_bottom:.2f} {w:.2f} {h:.2f} re f")
        if stroke_rgb:
            r, g, b = stroke_rgb
            cmds.append(f"{r:.3f} {g:.3f} {b:.3f} RG {line_w:.2f} w {x:.2f} {y_bottom:.2f} {w:.2f} {h:.2f} re S")
        if cmds:
            self.cur.extend(cmds)

    def line(self, x1, y1, x2, y2, rgb=(0.82, 0.85, 0.89), line_w=0.6):
        r, g, b = rgb
        self.cur.append(f"{r:.3f} {g:.3f} {b:.3f} RG {line_w:.2f} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S")

    def text(self, x, y, txt, size=9.0, bold=False, rgb=(0.06, 0.09, 0.16), align='left', box_w=0.0):
        s = _san(txt)
        if not s:
            return
        font_tag = '/F2' if bold else '/F1'
        tw = _text_width(s, size, bold)
        draw_x = x
        if align == 'right' and box_w > 0:
            draw_x = x + box_w - tw
        elif align == 'center' and box_w > 0:
            draw_x = x + max(0.0, (box_w - tw) / 2.0)
        r, g, b = rgb
        self.cur.append(f"{r:.3f} {g:.3f} {b:.3f} rg BT {font_tag} {size:.1f} Tf {draw_x:.2f} {y:.2f} Td ({_esc(s)}) Tj ET")

    def build_bytes(self, footer_left_text):
        total_pages = len(self.pages)
        objects = []
        objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
        # Reserve object 2 for /Pages
        objects.append(b"")
        # Fonts: F1 Regular = obj 3, F2 Bold = obj 4
        objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
        objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>")

        page_obj_ids = []
        for idx, ops in enumerate(self.pages, start=1):
            footer_ops = [
                f"0.82 0.85 0.89 RG 0.6 w {self.MARGIN_L:.2f} 34.00 m {self.MARGIN_R:.2f} 34.00 l S",
                f"0.39 0.45 0.55 rg BT /F1 7.5 Tf {self.MARGIN_L:.2f} 22.00 Td ({_esc(footer_left_text)}) Tj ET",
            ]
            pg_str = f"Page {idx} of {total_pages}"
            pw = _text_width(pg_str, 7.5, False)
            footer_ops.append(f"0.39 0.45 0.55 rg BT /F1 7.5 Tf {self.MARGIN_R - pw:.2f} 22.00 Td ({_esc(pg_str)}) Tj ET")

            stream_bytes = "\n".join(ops + footer_ops).encode('latin-1', 'replace')
            content_id = len(objects) + 1
            objects.append(b"<< /Length " + str(len(stream_bytes)).encode('ascii') + b" >>\nstream\n" + stream_bytes + b"\nendstream")

            page_id = len(objects) + 1
            page_obj_ids.append(page_id)
            objects.append(
                f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {int(self.PAGE_W)} {int(self.PAGE_H)}] "
                f"/Contents {content_id} 0 R /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> >>".encode('ascii')
            )

        kids_str = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
        objects[1] = f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_obj_ids)} >>".encode('ascii')

        pdf_out = io.BytesIO()
        pdf_out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
        xref_offsets = [0]
        for obj_idx, obj_data in enumerate(objects, 1):
            xref_offsets.append(pdf_out.tell())
            pdf_out.write(f"{obj_idx} 0 obj\n".encode('ascii'))
            pdf_out.write(obj_data)
            pdf_out.write(b"\nendobj\n")

        start_xref = pdf_out.tell()
        pdf_out.write(b"xref\n")
        pdf_out.write(f"0 {len(objects) + 1}\n".encode('ascii'))
        pdf_out.write(b"0000000000 65535 f \n")
        for off in xref_offsets[1:]:
            pdf_out.write(f"{off:010d} 00000 n \n".encode('ascii'))
        pdf_out.write(b"trailer\n")
        pdf_out.write(f"<< /Size {len(objects) + 1} /Root 1 0 R >>\n".encode('ascii'))
        pdf_out.write(b"startxref\n")
        pdf_out.write(f"{start_xref}\n".encode('ascii'))
        pdf_out.write(b"%%EOF\n")
        return pdf_out.getvalue()


def generate_pure_quotation_pdf(quotation):
    """
    Constructs a cleanly paginated, corporate A4 PDF-1.4 quotation document using
    dynamic word-wrapping, exact column spacing, full tax breakdown (CGST/SGST vs IGST),
    zero overlapping elements, and preserved historical financial snapshots.
    """
    from billing.tax_calculator import get_active_gst_config, calculate_order_tax_and_totals, resolve_is_intra_state

    cfg = get_active_gst_config()
    snap = dict(getattr(quotation, 'financial_snapshot', None) or {})

    company_name = snap.get('legal_name') or snap.get('company_name') or cfg.get('legal_name') or 'SHIVNATH AGENCIES'
    company_trade = snap.get('company_name') or cfg.get('company_name') or 'WATER WALA'
    company_address = snap.get('address') or cfg.get('registered_address') or 'Ekta Nagar, Pragati Nagar, LIC Colony, Near Mowa Thana, Raipur, Chhattisgarh'
    company_gstin = snap.get('gstin') or cfg.get('gstin') or '22AQNPK7620D1Z3'
    company_phone = snap.get('phone') or cfg.get('phone') or '+91 89669 25257'
    company_email = snap.get('email') or cfg.get('email') or 'support@shivnathagencies.com'

    q_number = quotation.quotation_number or f"Q-FRN-2026-{quotation.id:04d}"
    q_date = quotation.created_at.strftime('%d-%b-%Y') if quotation.created_at else datetime.now().strftime('%d-%b-%Y')
    q_status = (quotation.status or 'PUBLISHED').upper()
    q_validity = quotation.validity or 'Valid for 30 days from issuance'
    if getattr(quotation, 'valid_until', None):
        q_validity = f"{q_validity} (Till {quotation.valid_until.strftime('%d-%b-%Y')})"
    q_version = getattr(quotation, 'version', 1) or 1

    target_name = 'All Network Franchises & Key Accounts'
    target_meta = ''
    if quotation.franchise:
        target_name = quotation.franchise.business_name
        parts = [
            getattr(quotation.franchise, 'city', '') or '',
            getattr(quotation.franchise, 'territory', '') or '',
            f"GSTIN: {quotation.franchise.gst_number}" if getattr(quotation.franchise, 'gst_number', '') else '',
        ]
        target_meta = ' | '.join([p for p in parts if p])
        if getattr(quotation.franchise, 'address', ''):
            target_meta = f"{target_meta}\n{quotation.franchise.address}".strip()

    place_of_supply = (getattr(quotation, 'place_of_supply', '') or getattr(quotation, 'gst_state_name', '') or (quotation.franchise.city if quotation.franchise and quotation.franchise.city else cfg.get('state_name', 'Chhattisgarh'))).strip()

    # Build line items (supports multi-item `items_json` or single-product fallback)
    raw_items = list(getattr(quotation, 'items_json', None) or [])
    if not raw_items:
        p_name = quotation.product.name if quotation.product else quotation.title
        p_sku = getattr(quotation.product, 'sku', '') if quotation.product else ''
        p_size = getattr(quotation.product, 'size', '') if quotation.product else ''
        desc_full = f"{p_name}" + (f" [{p_sku}]" if p_sku else '')
        raw_items = [{
            'name': desc_full,
            'size': p_size or p_sku or 'Standard',
            'tier': quotation.quantity_tier or '1 Unit',
            'unit_price': float(quotation.unit_price or 0.0),
            'total_price': float(quotation.total_price or quotation.unit_price or 0.0),
        }]

    # Authoritative financial breakdown from snapshot OR current fields / centralized GST
    if snap and snap.get('final_amount') is not None:
        base_amt = Decimal(str(snap.get('base_amount', quotation.total_price or 0)))
        disc_pct = Decimal(str(snap.get('discount_percent', quotation.discount_percent or 0)))
        disc_amt = Decimal(str(snap.get('discount_amount', quotation.discount_amount or 0)))
        add_charges = Decimal(str(snap.get('additional_charges', quotation.additional_charges or 0)))
        taxable_amt = Decimal(str(snap.get('taxable_amount', quotation.taxable_amount or base_amt)))
        gst_rate = Decimal(str(snap.get('gst_rate', getattr(quotation, 'gst_rate', 0) or 0)))
        cgst_rate = Decimal(str(snap.get('cgst_rate', getattr(quotation, 'cgst_rate', 0) or 0)))
        sgst_rate = Decimal(str(snap.get('sgst_rate', getattr(quotation, 'sgst_rate', 0) or 0)))
        igst_rate = Decimal(str(snap.get('igst_rate', getattr(quotation, 'igst_rate', 0) or 0)))
        cgst_amt = Decimal(str(snap.get('cgst_amount', getattr(quotation, 'cgst_amount', 0) or 0)))
        sgst_amt = Decimal(str(snap.get('sgst_amount', getattr(quotation, 'sgst_amount', 0) or 0)))
        igst_amt = Decimal(str(snap.get('igst_amount', getattr(quotation, 'igst_amount', 0) or 0)))
        round_off_amt = Decimal(str(snap.get('round_off_amount', getattr(quotation, 'round_off_amount', 0) or 0)))
        final_amt = Decimal(str(snap.get('final_amount', quotation.final_amount or 0)))
        is_intra = bool(snap.get('is_intra_state', getattr(quotation, 'is_intra_state', True)))
        is_inclusive = bool(snap.get('is_price_inclusive_gst', getattr(quotation, 'is_price_inclusive_gst', False)))
    else:
        base_amt = Decimal(str(quotation.total_price if (quotation.total_price and quotation.total_price > 0) else (quotation.unit_price or 0)))
        disc_pct = Decimal(str(quotation.discount_percent or 0))
        disc_amt = (base_amt * (disc_pct / Decimal('100.00'))).quantize(Decimal('0.01'))
        add_charges = Decimal(str(quotation.additional_charges or 0))
        intra = resolve_is_intra_state(cfg.get('profile'), buyer_state=place_of_supply, buyer_gstin=getattr(quotation.franchise, 'gst_number', '') if quotation.franchise else '', place_of_supply=place_of_supply)
        calc = calculate_order_tax_and_totals(
            subtotal=base_amt,
            delivery_fee=add_charges,
            promo_discount=disc_amt,
            is_intra_state=intra,
            gst_rate=cfg['effective_gst_rate'],
            is_price_inclusive_gst=getattr(quotation, 'is_price_inclusive_gst', False),
            is_delivery_taxable=True,
            round_off_enabled=cfg.get('round_off_enabled', False),
        )
        taxable_amt = calc['taxable_amount']
        gst_rate = calc['gst_rate']
        cgst_rate = calc['cgst_rate']
        sgst_rate = calc['sgst_rate']
        igst_rate = calc['igst_rate']
        cgst_amt = calc['cgst_amount']
        sgst_amt = calc['sgst_amount']
        igst_amt = calc['igst_amount']
        round_off_amt = calc.get('round_off_amount', Decimal('0.00'))
        final_amt = calc['grand_total']
        is_intra = intra
        is_inclusive = calc['is_price_inclusive_gst']

    # Color Palette
    NAVY = (0.059, 0.090, 0.165)
    BLUE = (0.008, 0.518, 0.780)
    SLATE = (0.278, 0.333, 0.412)
    MUTED = (0.392, 0.455, 0.545)
    BG_SOFT = (0.961, 0.976, 0.992)
    BG_ZEBRA = (0.980, 0.988, 0.996)
    BORDER = (0.812, 0.851, 0.898)
    WHITE = (1.0, 1.0, 1.0)
    GREEN_TXT = (0.020, 0.480, 0.330)

    canvas = _PDFPageCanvas()

    # ================================================================
    # 1. HEADER BANNER
    # ================================================================
    hdr_h = 56.0
    canvas.rect(canvas.MARGIN_L, canvas.y - hdr_h, canvas.PRINT_W, hdr_h, fill_rgb=BLUE)
    canvas.text(48, canvas.y - 22, company_name.upper(), size=16.0, bold=True, rgb=WHITE)
    canvas.text(48, canvas.y - 36, f"{company_trade.upper()}  |  COMMERCIAL PRICING PROPOSAL & B2B QUOTATION", size=8.0, bold=False, rgb=(0.88, 0.96, 1.0))
    canvas.text(48, canvas.y - 48, f"GSTIN: {company_gstin}   |   Helpline: {company_phone}", size=8.0, bold=True, rgb=WHITE)

    # Right Badge inside Header
    canvas.rect(405, canvas.y - 47, 144, 38, fill_rgb=NAVY)
    canvas.text(405, canvas.y - 22, "OFFICIAL QUOTATION", size=9.0, bold=True, rgb=WHITE, align='center', box_w=144)
    canvas.text(405, canvas.y - 34, f"Ref: {q_number}", size=7.5, bold=False, rgb=(0.75, 0.90, 1.0), align='center', box_w=144)
    canvas.text(405, canvas.y - 43, f"v{q_version}  |  {q_status}", size=7.0, bold=True, rgb=(0.45, 0.85, 0.98), align='center', box_w=144)

    canvas.y -= (hdr_h + 12)

    # ================================================================
    # 2. ISSUING COMPANY DETAILS vs CUSTOMER / PROPOSAL METADATA
    # ================================================================
    col_w = 256.0
    gap = 11.0
    left_x = canvas.MARGIN_L
    right_x = canvas.MARGIN_L + col_w + gap

    comp_addr_lines = _wrap_to_width(company_address, col_w - 20, size_arg := 8.0) if False else _wrap_to_width(company_address, col_w - 20, 8.0, False)
    left_lines = [
        (f"{company_name}", True, NAVY, 9.0),
        *[(al, False, SLATE, 8.0) for al in comp_addr_lines],
        (f"GSTIN: {company_gstin}  |  State: {cfg.get('state_name', 'Chhattisgarh')} ({cfg.get('state_code', '22')})", False, SLATE, 8.0),
        (f"Phone: {company_phone}  |  Email: {company_email}", False, MUTED, 7.8),
    ]

    title_lines = _wrap_to_width(f"Subject: {quotation.title}", col_w - 20, 8.0, False)
    target_lines = _wrap_to_width(target_name, col_w - 20, 9.0, True)
    meta_extra = _wrap_to_width(target_meta, col_w - 20, 7.8, False) if target_meta else []
    val_lines = _wrap_to_width(f"Validity: {q_validity}", col_w - 20, 7.8, False)
    right_lines = [
        *[(tl, True, NAVY, 9.0) for tl in target_lines],
        *[(ml, False, SLATE, 7.8) for ml in meta_extra],
        *[(sl, False, SLATE, 8.0) for sl in title_lines],
        (f"Issued: {q_date}  |  Place of Supply: {place_of_supply}", False, SLATE, 7.8),
        *[(vl, False, MUTED, 7.8) for vl in val_lines],
    ]

    max_meta_lines = max(len(left_lines), len(right_lines))
    meta_box_h = 26.0 + max_meta_lines * 11.5

    canvas.rect(left_x, canvas.y - meta_box_h, col_w, meta_box_h, fill_rgb=BG_SOFT, stroke_rgb=BORDER)
    canvas.rect(right_x, canvas.y - meta_box_h, col_w, meta_box_h, fill_rgb=BG_SOFT, stroke_rgb=BORDER)

    canvas.text(left_x + 10, canvas.y - 14, "ISSUED BY (SUPPLIER)", size=7.5, bold=True, rgb=BLUE)
    ly = canvas.y - 27
    for txt, bld, col, sz in left_lines:
        canvas.text(left_x + 10, ly, txt, size=sz, bold=bld, rgb=col)
        ly -= 11.5

    canvas.text(right_x + 10, canvas.y - 14, "QUOTATION PREPARED FOR (RECIPIENT)", size=7.5, bold=True, rgb=BLUE)
    ry = canvas.y - 27
    for txt, bld, col, sz in right_lines:
        canvas.text(right_x + 10, ry, txt, size=sz, bold=bld, rgb=col)
        ry -= 11.5

    canvas.y -= (meta_box_h + 14)

    # ================================================================
    # 3. ITEMIZED PRICING TABLE (Exact widths summing to 523pt)
    # ================================================================
    # Cols: #(24), Product Description(188), Pkg/Size(70), Tier/Qty(88), Rate(72), Total(81) => 523pt
    COLS = [
        ('idx', '#', 24.0, 'center'),
        ('desc', 'Product / Service Description', 188.0, 'left'),
        ('size', 'Pkg / Size', 70.0, 'left'),
        ('tier', 'Tier / Volume', 88.0, 'left'),
        ('rate', 'Rate (INR)', 72.0, 'right'),
        ('total', 'Total (INR)', 81.0, 'right'),
    ]

    def draw_table_header(c, continuation=False):
        if continuation:
            c.text(c.MARGIN_L, c.y - 12, f"{company_name}  |  Official Quotation #{q_number} (Continued)", size=8.5, bold=True, rgb=BLUE)
            c.y -= 20
        th = 22.0
        c.rect(c.MARGIN_L, c.y - th, c.PRINT_W, th, fill_rgb=NAVY)
        cx = c.MARGIN_L
        for _, label, w, align in COLS:
            c.text(cx + 5, c.y - 14.5, label, size=8.0, bold=True, rgb=WHITE, align=align, box_w=w - 10)
            cx += w
        c.y -= th

    def draw_cont_header(c):
        draw_table_header(c, continuation=True)

    draw_table_header(canvas, continuation=False)

    for idx, it in enumerate(raw_items, start=1):
        desc_txt = it.get('name') or it.get('description') or it.get('product_name') or 'Water Product'
        size_txt = it.get('size') or it.get('package_size') or 'Standard'
        tier_txt = it.get('tier') or it.get('quantity_tier') or f"{it.get('quantity', 1)} Units"
        rate_txt = _fmt_money(it.get('unit_price', 0))
        tot_val = it.get('total_price') if it.get('total_price') is not None else (float(it.get('unit_price', 0)) * float(it.get('quantity', 1)))
        total_txt = _fmt_money(tot_val)

        w_desc = _wrap_to_width(desc_txt, 188.0 - 10, 8.5, False)
        w_size = _wrap_to_width(size_txt, 70.0 - 10, 8.2, False)
        w_tier = _wrap_to_width(tier_txt, 88.0 - 10, 8.2, False)

        line_count = max(len(w_desc), len(w_size), len(w_tier), 1)
        row_h = max(24.0, line_count * 11.5 + 10.0)

        canvas.ensure_space(row_h + 10, draw_cont_header)

        fill = BG_ZEBRA if idx % 2 == 0 else WHITE
        canvas.rect(canvas.MARGIN_L, canvas.y - row_h, canvas.PRINT_W, row_h, fill_rgb=fill, stroke_rgb=BORDER, line_w=0.5)

        # Draw column vertical dividers cleanly
        cx = canvas.MARGIN_L
        for c_idx, (_, _, w, _) in enumerate(COLS[:-1]):
            cx += w
            canvas.line(cx, canvas.y, cx, canvas.y - row_h, rgb=BORDER, line_w=0.4)

        text_top = canvas.y - 14.0
        cx = canvas.MARGIN_L
        # #
        canvas.text(cx + 5, text_top, str(idx), size=8.5, bold=True, rgb=SLATE, align='center', box_w=24.0 - 10)
        cx += 24.0
        # Desc
        for li, ltxt in enumerate(w_desc):
            canvas.text(cx + 5, text_top - li * 11.5, ltxt, size=8.5, bold=(li == 0), rgb=NAVY if li == 0 else SLATE)
        cx += 188.0
        # Size
        for li, ltxt in enumerate(w_size):
            canvas.text(cx + 5, text_top - li * 11.5, ltxt, size=8.2, bold=False, rgb=SLATE)
        cx += 70.0
        # Tier
        for li, ltxt in enumerate(w_tier):
            canvas.text(cx + 5, text_top - li * 11.5, ltxt, size=8.2, bold=False, rgb=SLATE)
        cx += 88.0
        # Rate
        canvas.text(cx + 5, text_top, rate_txt, size=8.5, bold=False, rgb=NAVY, align='right', box_w=72.0 - 10)
        cx += 72.0
        # Total
        canvas.text(cx + 5, text_top, total_txt, size=8.5, bold=True, rgb=NAVY, align='right', box_w=81.0 - 10)

        canvas.y -= row_h

    canvas.y -= 14

    # ================================================================
    # 4. FINANCIAL & TAX SUMMARY (Dedicated Non-Overlapping Table) + NOTES
    # ================================================================
    fin_rows = [
        ("Base Quoted Amount:", f"INR {_fmt_money(base_amt)}", False, NAVY),
    ]
    if disc_amt > Decimal('0.00'):
        fin_rows.append((f"Discount ({_fmt_rate(disc_pct)}%):", f"-INR {_fmt_money(disc_amt)}", False, GREEN_TXT))
    if add_charges > Decimal('0.00'):
        fin_rows.append(("Logistics / Packaging:", f"+INR {_fmt_money(add_charges)}", False, SLATE))

    fin_rows.append((
        "Taxable Amount (Excl. GST):" if is_inclusive else "Taxable Amount:",
        f"INR {_fmt_money(taxable_amt)}",
        True,
        NAVY,
    ))

    if gst_rate > Decimal('0.00'):
        if is_intra:
            fin_rows.append((f"CGST ({_fmt_rate(cgst_rate)}%):", f"INR {_fmt_money(cgst_amt)}", False, SLATE))
            fin_rows.append((f"SGST ({_fmt_rate(sgst_rate)}%):", f"INR {_fmt_money(sgst_amt)}", False, SLATE))
        else:
            fin_rows.append((f"IGST ({_fmt_rate(igst_rate)}%):", f"INR {_fmt_money(igst_amt)}", False, SLATE))
    else:
        fin_rows.append(("GST Tax (0%):", "INR 0.00", False, MUTED))

    if round_off_amt != Decimal('0.00'):
        sign = '+' if round_off_amt > Decimal('0.00') else ''
        fin_rows.append(("Round Off:", f"{sign}INR {_fmt_money(round_off_amt)}", False, MUTED))

    summary_row_h = 18.0
    final_bar_h = 26.0
    summary_total_h = len(fin_rows) * summary_row_h + final_bar_h + 6.0

    notes_raw = quotation.notes or "Direct central dispatch / franchise fulfillment strictly against confirmed schedule and verified GST invoice."
    policy_lines = _wrap_to_width(notes_raw, 240.0 - 18, 8.0, False)
    tax_mode_note = f"GST Pricing Mode: {'Inclusive of GST' if is_inclusive else 'Exclusive (+ GST Applied)'} @ {_fmt_rate(gst_rate)}% ({'Intra-State CGST+SGST' if is_intra else 'Inter-State IGST'})"
    tax_mode_lines = _wrap_to_width(tax_mode_note, 240.0 - 18, 7.8, True)
    notes_box_h = 24.0 + (len(policy_lines) + len(tax_mode_lines)) * 11.5 + 10.0

    block_h = max(summary_total_h, notes_box_h)
    canvas.ensure_space(block_h + 12)

    # Left Notes / Tax Mode Box
    notes_w = 242.0
    canvas.rect(canvas.MARGIN_L, canvas.y - block_h, notes_w, block_h, fill_rgb=BG_SOFT, stroke_rgb=BORDER)
    canvas.text(canvas.MARGIN_L + 10, canvas.y - 14, "COMMERCIAL & TAX SUMMARY NOTES", size=7.8, bold=True, rgb=BLUE)
    ny = canvas.y - 28
    for tl in tax_mode_lines:
        canvas.text(canvas.MARGIN_L + 10, ny, tl, size=7.8, bold=True, rgb=NAVY)
        ny -= 11.5
    ny -= 4
    for pl in policy_lines:
        canvas.text(canvas.MARGIN_L + 10, ny, pl, size=8.0, bold=False, rgb=SLATE)
        ny -= 11.5

    # Right Summary Table Box
    sum_w = 269.0
    sum_x = canvas.MARGIN_R - sum_w
    canvas.rect(sum_x, canvas.y - block_h, sum_w, block_h, fill_rgb=WHITE, stroke_rgb=BORDER)
    fy = canvas.y
    for r_idx, (lbl, val, is_bold, col) in enumerate(fin_rows):
        row_y = fy - summary_row_h
        if r_idx % 2 == 1:
            canvas.rect(sum_x + 0.5, row_y, sum_w - 1.0, summary_row_h, fill_rgb=BG_ZEBRA)
        canvas.text(sum_x + 10, row_y + 5.5, lbl, size=8.3, bold=is_bold, rgb=col)
        canvas.text(sum_x + 10, row_y + 5.5, val, size=8.5, bold=is_bold, rgb=col, align='right', box_w=sum_w - 20)
        canvas.line(sum_x, row_y, sum_x + sum_w, row_y, rgb=BORDER, line_w=0.4)
        fy = row_y

    # Highlighted Final Contract Amount Bar at bottom of Summary Box (guaranteed non-overlapping)
    final_bar_y = canvas.y - block_h
    canvas.rect(sum_x, final_bar_y, sum_w, final_bar_h, fill_rgb=BLUE)
    canvas.text(sum_x + 10, final_bar_y + 8.5, "FINAL CONTRACT AMOUNT", size=8.8, bold=True, rgb=WHITE)
    canvas.text(sum_x + 10, final_bar_y + 8.0, f"INR {_fmt_money(final_amt)}", size=10.5, bold=True, rgb=WHITE, align='right', box_w=sum_w - 20)

    canvas.y -= (block_h + 14)

    # ================================================================
    # 5. TERMS, CONDITIONS & SPECIFICATIONS
    # ================================================================
    terms_text = (
        quotation.applicable_terms
        or "1. All packaged drinking water complies with BIS IS 14543 & FSSAI certification standards. "
           "2. Rates are valid for the quoted volume tier and effective within the stated validity window. "
           "3. Applicable GST (CGST/SGST or IGST) is charged/computed per centralized billing configuration and place of supply. "
           "4. Dispatches are fulfilled upon verified payment confirmation or approved dealer credit terms."
    )
    terms_lines = _wrap_to_width(terms_text, canvas.PRINT_W - 20, 8.0, False)
    terms_h = 26.0 + len(terms_lines) * 11.5 + 8.0
    canvas.ensure_space(terms_h + 10)

    canvas.rect(canvas.MARGIN_L, canvas.y - terms_h, canvas.PRINT_W, terms_h, fill_rgb=BG_SOFT, stroke_rgb=BORDER)
    canvas.text(canvas.MARGIN_L + 10, canvas.y - 14, "TERMS, CONDITIONS & SPECIFICATIONS", size=8.0, bold=True, rgb=NAVY)
    ty = canvas.y - 28
    for tl in terms_lines:
        canvas.text(canvas.MARGIN_L + 10, ty, tl, size=8.0, bold=False, rgb=SLATE)
        ty -= 11.5

    canvas.y -= (terms_h + 16)

    # ================================================================
    # 6. AUTHORIZED SIGNATURE / DIGITAL APPROVAL (Flows cleanly, no empty void)
    # ================================================================
    sig_h = 58.0
    canvas.ensure_space(sig_h + 8)
    canvas.rect(canvas.MARGIN_L, canvas.y - sig_h, canvas.PRINT_W, sig_h, fill_rgb=WHITE, stroke_rgb=BORDER)
    canvas.line(canvas.MARGIN_L + canvas.PRINT_W / 2.0, canvas.y, canvas.MARGIN_L + canvas.PRINT_W / 2.0, canvas.y - sig_h, rgb=BORDER, line_w=0.5)

    canvas.text(canvas.MARGIN_L + 12, canvas.y - 15, "ISSUED BY", size=7.5, bold=True, rgb=BLUE)
    canvas.text(canvas.MARGIN_L + 12, canvas.y - 28, "Commercial Sales & B2B Desk", size=8.5, bold=True, rgb=NAVY)
    canvas.text(canvas.MARGIN_L + 12, canvas.y - 40, f"{company_name} ({company_trade})", size=8.0, bold=False, rgb=SLATE)

    sig_rx = canvas.MARGIN_L + canvas.PRINT_W / 2.0 + 12
    canvas.text(sig_rx, canvas.y - 15, "AUTHORIZED SIGNATORY / DIGITAL SEAL", size=7.5, bold=True, rgb=BLUE)
    if getattr(quotation, 'accepted_at', None):
        acc_by = quotation.accepted_by.get_full_name() or quotation.accepted_by.username if quotation.accepted_by else 'Authorized Partner'
        canvas.text(sig_rx, canvas.y - 28, f"Accepted Electronically by {acc_by}", size=8.2, bold=True, rgb=GREEN_TXT)
        canvas.text(sig_rx, canvas.y - 40, f"Timestamp: {quotation.accepted_at.strftime('%d-%b-%Y %H:%M')}", size=7.8, bold=False, rgb=SLATE)
    else:
        canvas.text(sig_rx, canvas.y - 28, f"Digitally Verified Proposal (#{q_number})", size=8.2, bold=True, rgb=NAVY)
        canvas.text(sig_rx, canvas.y - 40, f"Issued Date: {q_date}  |  Computer Generated Quotation", size=7.8, bold=False, rgb=MUTED)

    return canvas.build_bytes(f"Official Quotation Ref #{q_number} (v{q_version})  |  {company_name} - {company_trade}")
