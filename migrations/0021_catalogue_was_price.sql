-- Prompt 06 (programme data): the crossed-out ("was") price becomes editable in Admin > Programmes, like every other
-- catalogue field. Additive only: one nullable column on the drafts table. NULL means "no crossed-out price".
-- The live programmes table already has was_kobo (migration 0001); publishing a draft now copies this value there.
-- Older Workers ignore the column (they keep the previous "a price change clears the crossed-out price" rule).
ALTER TABLE programme_drafts ADD COLUMN was_kobo INTEGER;

-- Drafts that already exist keep the result the old rule would have given at publication: the live crossed-out price
-- stays when the draft's local tuition equals the live one, and is dropped when the tuition changes.
UPDATE programme_drafts SET was_kobo = (SELECT p.was_kobo FROM programmes p WHERE p.slug = programme_drafts.slug AND p.price_kobo = programme_drafts.price_kobo)
WHERE was_kobo IS NULL;
