# Kuvika — controlled document triage tests

Do not set EMAIL_RECEIPT_WORKER_ENABLED=true and do not release the global inbound-email activation gate until every applicable case below passes in a controlled environment with fictitious documents and a test company.

## Preconditions
- Confirm the production worker remains disabled.
- Confirm the global activation gate remains false.
- Use a dedicated test company and authorized recipient address. Use only fictitious names, test IBAN/phone values and amounts. Do not use a real customer PDF or send a real payment. Keep the test transaction date within 48 hours for the approved case.
- Record baseline receipts count, email quota usage, WhatsApp quota usage, in-app notifications and private Storage objects.
- Use a fresh unique email/message id for each test. Never test with real customer documents.

## Test 1 — authentic synthetic bank proof
Send a generated test PDF with a supported Angola bank/network anchor, valid AO06 IBAN (or Multicaixa Express destination mobile), amount, transaction date/time and operation reference.
Expected: one receipt row; forensic status approved; email or WhatsApp channel quota changes by exactly one; one internal green/approved notification; no cross-channel quota change.

## Test 2 — synthetic tampered/invalid payment proof
Send a test PDF that still satisfies payment-proof structure but has a controlled forensic inconsistency (e.g. invalid transaction date or deliberately inconsistent metadata).
Expected: one receipt row with rejected/fraud outcome; the relevant channel quota changes by one; one red forensic alert; never classify it as NON_FINANCIAL_DOCUMENT.

## Test 3 — proforma/contract
Send a PDF containing clear commercial markers (Fatura Proforma, Proforma, Orçamento or Contrato) and no completed bank settlement structure.
Expected: no receipts row; no quota change; no financial notification; attachment status ignored_non_financial; email log ignored_non_financial_count=1 and total_attachments_pdf=1; file_path remains NULL and no object is created in the permanent kuvika-receipts bucket.

## Test 4 — corrupt, password-protected or image-only PDF
Run separate variants for a corrupt/password-protected PDF and a raster-only PDF with no extractable text. The raster-only fixture must contain the visible test text on the page as an image, with no selectable text layer.
Expected: no receipts row; no quota change; no financial notification; attachment status inconclusive; email log inconclusive_count=1 and total_attachments_pdf=1; file_path remains NULL and no object is created in the permanent kuvika-receipts bucket. WhatsApp receives a neutral request for an original readable PDF.

## Test 5 — mixed email
Send one email containing the known-good test fixture from Test 1 and the proforma PDF from Test 3 as separate attachments.
Expected: only the payment proof creates a receipts row, consumes one email quota and generates one approved notification; the proforma is ignored; total_attachments_pdf=2, valid_proofs_count=1, ignored_non_financial_count=1 and consolidated status partially_processed.

## Isolation and regression checks
- Confirm all log aggregation predicates use both company_id and email_id.
- Confirm company B's matching hash/reference does not block company A's receipt.
- Confirm accountants still see only approved/confirmed receipts for actively linked companies.
- Confirm the accountant spreadsheet preserves all existing columns and shows source/remitter separately (email sender for email; WhatsApp source for WhatsApp).
- Confirm no automatic outbound email is sent.
- Confirm NON_FINANCIAL_DOCUMENT and INCONCLUSIVE_DOCUMENT are classified in memory by the inbound webhook before any permanent Storage upload.
- Confirm PAYMENT_PROOF is uploaded to the private bucket before forensic processing, and the stored file remains available for both approved and rejected forensic outcomes.
- Confirm a paused company address processes no financial attachments; it only recognizes the allowlisted Google forwarding-confirmation message and exposes its validated Google-hosted link through the authenticated company RPC for a deliberate administrator click.
- Confirm WhatsApp queue, notifications, categories and quota remain unchanged for PAYMENT_PROOF.
- Confirm ignored/inconclusive PDFs are not in receipts, not visible in accountant sheet, and do not produce financial notifications.
