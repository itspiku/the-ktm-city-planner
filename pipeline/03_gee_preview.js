// Phase 2 visual check: paste into https://code.earthengine.google.com and press Run.
// Shows the summer surface temperature, NDVI and albedo for the study area.
// Use it to confirm Swoyambhu forest and Rani Pokhari look cooler than New Road / Putalisadak.

var box = ee.Geometry.Rectangle([85.285, 27.690, 85.325, 27.720]);
Map.centerObject(box, 14);

var landsat = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
  .merge(ee.ImageCollection('LANDSAT/LC09/C02/T1_L2'))
  .filterBounds(box)
  .filter(ee.Filter.calendarRange(2019, 2025, 'year'))
  .filter(ee.Filter.calendarRange(3, 6, 'month'))
  .filter(ee.Filter.lt('CLOUD_COVER', 70))
  .map(function (img) {
    var clear = img.select('QA_PIXEL').bitwiseAnd(31).eq(0);
    var lst = img.select('ST_B10').multiply(0.00341802).add(149.0).subtract(273.15).rename('lst_c');
    var sr = img.select(['SR_B2', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7']).multiply(0.0000275).add(-0.2);
    var albedo = sr.expression(
      '0.356*b2 + 0.130*b4 + 0.373*b5 + 0.085*b6 + 0.072*b7 - 0.0018',
      {b2: sr.select('SR_B2'), b4: sr.select('SR_B4'), b5: sr.select('SR_B5'),
       b6: sr.select('SR_B6'), b7: sr.select('SR_B7')}).rename('albedo');
    return lst.addBands(albedo).updateMask(clear);
  });

print('Landsat scenes used:', landsat.size());

var lst = landsat.select('lst_c').median().clip(box);
var albedo = landsat.select('albedo').median().clip(box);

var ndvi = ee.ImageCollection('COPERNICUS/S2_SR_HARMONIZED')
  .filterBounds(box)
  .filter(ee.Filter.calendarRange(2019, 2025, 'year'))
  .filter(ee.Filter.calendarRange(3, 6, 'month'))
  .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 60))
  .map(function (img) {
    var scl = img.select('SCL');
    var bad = scl.eq(0).or(scl.eq(3)).or(scl.eq(8)).or(scl.eq(9)).or(scl.eq(10)).or(scl.eq(11));
    return img.normalizedDifference(['B8', 'B4']).rename('ndvi').updateMask(bad.not());
  })
  .median().clip(box);

Map.addLayer(ndvi, {min: 0, max: 0.7, palette: ['#d9d9d9', '#a1d99b', '#238b45']}, 'NDVI (summer)', false);
Map.addLayer(albedo, {min: 0.08, max: 0.3, palette: ['black', 'white']}, 'Albedo', false);
Map.addLayer(lst, {min: 28, max: 42, palette: ['#313695', '#74add1', '#ffffbf', '#f46d43', '#a50026']},
             'Surface temperature °C (summer median)');

print('Mean LST (°C) in box:', lst.reduceRegion({reducer: ee.Reducer.mean(), geometry: box, scale: 30}));
