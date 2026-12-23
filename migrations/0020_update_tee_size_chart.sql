-- Migration 0020: Update Oversized T-Shirt garment size chart to XS–XXL (inches)
-- Scoped strictly to Oversized T-Shirt products using either empty measurements or
-- the legacy S–XXL default preset (S:40/18.5/28/8.5..XXL:48/22.5/32/10.5).
-- Preserves denim, regular-fit tees, baby tees, hoodies, and any customized product measurements.

UPDATE products
SET size_measurements = '[{"size":"XS","chest":40,"length":27,"shoulder":19,"sleeveLength":8},{"size":"S","chest":42,"length":27.5,"shoulder":20,"sleeveLength":8.5},{"size":"M","chest":44,"length":28,"shoulder":21,"sleeveLength":9},{"size":"L","chest":46,"length":28.5,"shoulder":22,"sleeveLength":9.5},{"size":"XL","chest":48,"length":29,"shoulder":23,"sleeveLength":10},{"size":"XXL","chest":50,"length":29.5,"shoulder":24,"sleeveLength":10.5}]'
WHERE (
    LOWER(COALESCE(category, '')) LIKE '%oversized%'
    OR LOWER(COALESCE(subcategory, '')) LIKE '%oversized%'
    OR LOWER(COALESCE(collection, '')) LIKE '%oversized%'
    OR LOWER(COALESCE(fit, '')) LIKE '%oversized%'
    OR LOWER(COALESCE(name, '')) LIKE '%oversized%'
    OR LOWER(COALESCE(tags, '')) LIKE '%oversized%'
    OR EXISTS (
      SELECT 1 FROM product_specifications ps
      WHERE ps.product_id = products.id
        AND LOWER(COALESCE(ps.label, '')) = 'fit'
        AND LOWER(COALESCE(ps.value, '')) LIKE '%oversized%'
    )
  )
  AND LOWER(COALESCE(category, '')) NOT IN ('denim', 'essential tees', 'classic tees', 'baby tees', 'hoodies', 'accessories')
  AND LOWER(COALESCE(collection, '')) != 'denim'
  AND (
    TRIM(COALESCE(size_measurements, '')) IN ('', '[]')
    OR (
      REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%chest:40%'
      AND REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%shoulder:18.5%'
      AND REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%length:28%'
      AND REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%sleeve:8.5%'
      AND REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%chest:48%'
      AND REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%shoulder:22.5%'
      AND REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%length:32%'
      AND REPLACE(REPLACE(size_measurements, ' ', ''), '"', '') LIKE '%sleeve:10.5%'
    )
  );
