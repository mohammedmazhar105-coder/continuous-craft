-- Forward-only phone normalisation. Values that match the supported Indian
-- mobile formats are rewritten to the canonical 10-digit form. Anything that
-- does not match is left untouched and reported as a warning, never deleted.
--
-- Supported inputs: 9876543210, 09876543210, 919876543210, +91 98765 43210,
-- with spaces, dashes and brackets ignored.

CREATE OR REPLACE FUNCTION cc_normalize_indian_mobile(raw text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
AS $$
DECLARE
  digits text;
BEGIN
  IF raw IS NULL OR btrim(raw) = '' THEN
    RETURN NULL;
  END IF;

  -- Reject letters and other unsupported characters instead of silently
  -- extracting whatever digits happen to be present.
  IF raw !~ '^[0-9+()[:space:]-]+$' THEN
    RETURN NULL;
  END IF;

  digits := regexp_replace(raw, '[^0-9]', '', 'g');

  IF digits ~ '^0[6-9][0-9]{9}$' THEN
    digits := substr(digits, 2);
  END IF;
  IF digits ~ '^91[6-9][0-9]{9}$' THEN
    digits := substr(digits, 3);
  END IF;

  IF digits ~ '^[6-9][0-9]{9}$' THEN
    RETURN digits;
  END IF;

  RETURN NULL;
END;
$$;

DO $$
DECLARE
  item RECORD;
  normalized text;
  updated_count integer := 0;
  invalid_count integer := 0;
BEGIN
  FOR item IN SELECT id, phone FROM "users" WHERE phone IS NOT NULL AND btrim(phone) <> '' LOOP
    normalized := cc_normalize_indian_mobile(item.phone);
    IF normalized IS NULL THEN
      invalid_count := invalid_count + 1;
      RAISE WARNING 'Invalid phone retained: users id=%, value=%', item.id, item.phone;
    ELSIF normalized <> item.phone THEN
      UPDATE "users" SET phone = normalized WHERE id = item.id;
      updated_count := updated_count + 1;
    END IF;
  END LOOP;

  FOR item IN SELECT id, phone FROM "contractor_profiles" WHERE phone IS NOT NULL AND btrim(phone) <> '' LOOP
    normalized := cc_normalize_indian_mobile(item.phone);
    IF normalized IS NULL THEN
      invalid_count := invalid_count + 1;
      RAISE WARNING 'Invalid phone retained: contractor_profiles id=%, value=%', item.id, item.phone;
    ELSIF normalized <> item.phone THEN
      UPDATE "contractor_profiles" SET phone = normalized WHERE id = item.id;
      updated_count := updated_count + 1;
    END IF;
  END LOOP;

  FOR item IN SELECT id, phone FROM "briefs" WHERE phone IS NOT NULL AND btrim(phone) <> '' LOOP
    normalized := cc_normalize_indian_mobile(item.phone);
    IF normalized IS NULL THEN
      invalid_count := invalid_count + 1;
      RAISE WARNING 'Invalid phone retained: briefs id=%, value=%', item.id, item.phone;
    ELSIF normalized <> item.phone THEN
      UPDATE "briefs" SET phone = normalized WHERE id = item.id;
      updated_count := updated_count + 1;
    END IF;
  END LOOP;

  RAISE NOTICE 'Phone normalisation complete: % valid rows updated, % invalid rows retained',
    updated_count, invalid_count;
END;
$$;

DROP FUNCTION cc_normalize_indian_mobile(text);
