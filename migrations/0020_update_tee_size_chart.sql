-- Migration 0020: Update RIOTOUS T-shirt & tops garment size chart to XS–XXL (inches)
-- Replaces legacy seeded/preset/empty S–XXL size_measurements rows on non-denim products.

UPDATE products
SET size_measurements = '[{"size":"XS","chest":40,"length":27,"shoulder":19,"sleeve":8},{"size":"S","chest":42,"length":27.5,"shoulder":20,"sleeve":8.5},{"size":"M","chest":44,"length":28,"shoulder":21,"sleeve":9},{"size":"L","chest":46,"length":28.5,"shoulder":22,"sleeve":9.5},{"size":"XL","chest":48,"length":29,"shoulder":23,"sleeve":10},{"size":"XXL","chest":50,"length":29.5,"shoulder":24,"sleeve":10.5}]'
WHERE LOWER(COALESCE(category, '')) != 'denim'
  AND LOWER(COALESCE(collection, '')) != 'denim'
  AND (
    id IN (
      'prod-oversized-black-tee',
      'prod-premium-white-tee',
      'prod-classic-red-tee',
      'prod-heavyweight-grey-tee',
      'prod-streetwear-blue-tee',
      'prod-baki-hanma-oversized-tee',
      'prod-satoru-gojo-graphic-tee',
      'prod-anime-swordsman-tee'
    )
    OR TRIM(COALESCE(size_measurements, '')) IN ('', '[]')
    OR size_measurements LIKE '%toFitChest%'
  );
