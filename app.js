// Global State
let map;
let layerGroup;
let parsedData = [];
let headers = [];
let plottedLayers = []; // To keep track of layers for filtering [{layer: L.Layer, data: RowObject}]
let rncGeoJsonLayer = null;
let rncLayerGroup = null;
let lacGeoJsonLayer = null;
let lacLayerGroup = null;
let initialPlotDone = false;
let currentFilterConfig = {
  header: null,
  allowedValues: new Set()
};
let valueColors = {}; // Maps distinct_value -> #color

// Map Settings
let BASE_RADIUS = 150; // 150 meters representation for sectors
let BEAM_WIDTH = 40; // 40 degrees standard beam width
let SECTOR_OPACITY = 1;
let DOT_SIZE = 5;
let RENDER_DOTS_ONLY = true;

document.addEventListener('DOMContentLoaded', () => {
  initMap();
  setupEventListeners();
});

function initMap() {
  // Initialize Leaflet map
  map = L.map('map', {
    zoomControl: false, // We can add it manually
    preferCanvas: true  // MASSIVE performance optimization for thousands of sectors and points
  }).setView([31.7917, -7.0926], 6); // Default view somewhere in Morocco based on coordinate trends, users can zoom

  L.control.zoom({
    position: 'bottomright'
  }).addTo(map);

  // Base Maps Definition
  const standardMap = L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; OpenStreetMap contributors',
    maxZoom: 20
  });

  const satelliteMap = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
    attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community',
    maxZoom: 19 // Esri standard max
  });

  // Default
  standardMap.addTo(map);

  // Map Controls Layer
  const baseMaps = {
    "Standard Map": standardMap,
    "Satellite Mode": satelliteMap
  };

  L.control.layers(baseMaps, null, { position: 'topright' }).addTo(map);

  layerGroup = L.layerGroup().addTo(map);
  rncLayerGroup = L.layerGroup().addTo(map);
  lacLayerGroup = L.layerGroup().addTo(map);
}

function setupEventListeners() {
  const fileInput = document.getElementById('excelUpload');
  fileInput.addEventListener('change', handleFileUpload);

  document.getElementById('plot-btn').addEventListener('click', plotData);

  document.getElementById('filter-header-select').addEventListener('change', handleFilterHeaderSelect);
  
  document.getElementById('btn-select-all').addEventListener('click', () => toggleAllCheckboxes(true));
  document.getElementById('btn-deselect-all').addEventListener('click', () => toggleAllCheckboxes(false));
  
  document.getElementById('filter-search').addEventListener('input', filterCheckboxList);
  
  document.getElementById('apply-filter-btn').addEventListener('click', applyFilter);
  
  // Hook up select/deselect logic to trigger applyFilter automatically
  document.getElementById('btn-select-all').addEventListener('click', () => { toggleAllCheckboxes(true); applyFilter(); });
  document.getElementById('btn-deselect-all').addEventListener('click', () => { toggleAllCheckboxes(false); applyFilter(); });

  // Debounce setup for highly intensive configs
  let plotTimeout;
  const debouncedPlot = (e) => {
    clearTimeout(plotTimeout);
    plotTimeout = setTimeout(() => plotData(e), 150); // wait 150ms after user stops dragging/typing
  };

  // Hook up responsive plot rendering for config
  document.getElementById('radius-input').addEventListener('input', debouncedPlot);
  document.getElementById('beamwidth-input').addEventListener('input', debouncedPlot);
  document.getElementById('opacity-input').addEventListener('input', debouncedPlot);
  document.getElementById('dot-size-input').addEventListener('input', debouncedPlot);
  document.getElementById('render-dots-only').addEventListener('change', plotData);
  
  // Exports
  document.getElementById('export-filtered-btn').addEventListener('click', () => exportKML(true));
  document.getElementById('export-all-btn').addEventListener('click', () => exportKML(false));
  document.getElementById('export-sites-btn').addEventListener('click', () => exportSitesKML());

  // RNC Layers
  document.getElementById('toggle-rnc-layer').addEventListener('change', handleRncLayerToggle);
  document.getElementById('toggle-lac-layer').addEventListener('change', handleLacLayerToggle);
}

async function handleRncLayerToggle(e) {
  if (e.target.checked) {
    if (!rncGeoJsonLayer) {
      try {
        const response = await fetch('rnc_boundaries.geojson');
        const data = await response.json();
        rncGeoJsonLayer = L.geoJSON(data, {
          style: function(feature) {
             let pColor = '#eab308'; // Default Amber
             const header = document.getElementById('filter-header-select').value;
             if (header && feature.properties && feature.properties.RNC && valueColors[feature.properties.RNC]) {
                 pColor = valueColors[feature.properties.RNC];
             }
             return {
               color: pColor,
               weight: 2,
               fillOpacity: 0.1
             };
          },
          onEachFeature: function(feature, layer) {
             if (feature.properties && feature.properties.RNC) {
                layer.bindTooltip(`<strong>RNC Zone:</strong> ${feature.properties.RNC}`, { sticky: true, className: 'custom-tooltip' });
             }
          }
        });
      } catch (err) {
        console.error("Error loading RNC GeoJSON:", err);
        alert("Could not load RNC boundaries. Make sure 'rnc_boundaries.geojson' is in the root directory.");
        e.target.checked = false;
        return;
      }
    }
    rncGeoJsonLayer.addTo(rncLayerGroup);
  } else {
    if (rncGeoJsonLayer && rncLayerGroup.hasLayer(rncGeoJsonLayer)) {
      rncLayerGroup.removeLayer(rncGeoJsonLayer);
    }
  }
}

async function handleLacLayerToggle(e) {
  if (e.target.checked) {
    if (!lacGeoJsonLayer) {
      try {
        const response = await fetch('lac_boundaries.geojson');
        const data = await response.json();
        lacGeoJsonLayer = L.geoJSON(data, {
          style: function(feature) {
             let pColor = '#ef4444'; // Default Red
             const header = document.getElementById('filter-header-select').value;
             if (header && feature.properties && feature.properties.LAC && valueColors[feature.properties.LAC]) {
                 pColor = valueColors[feature.properties.LAC];
             }
             return {
               color: pColor,
               weight: 2,
               fillOpacity: 0.1
             };
          },
          onEachFeature: function(feature, layer) {
             if (feature.properties && feature.properties.LAC) {
                layer.bindTooltip(`<strong>LAC Zone:</strong> ${feature.properties.LAC}`, { sticky: true, className: 'custom-tooltip' });
             }
          }
        });
      } catch (err) {
        console.error("Error loading LAC GeoJSON:", err);
        alert("Could not load LAC boundaries. Make sure 'lac_boundaries.geojson' is in the root directory.");
        e.target.checked = false;
        return;
      }
    }
    lacGeoJsonLayer.addTo(lacLayerGroup);
  } else {
    if (lacGeoJsonLayer && lacLayerGroup.hasLayer(lacGeoJsonLayer)) {
      lacLayerGroup.removeLayer(lacGeoJsonLayer);
    }
  }
}

function handleFileUpload(e) {
  const file = e.target.files[0];
  if (!file) return;

  document.getElementById('file-name').innerText = file.name;
  
  const reader = new FileReader();
  reader.onload = function(e) {
    const data = new Uint8Array(e.target.result);
    const workbook = XLSX.read(data, {type: 'array'});
    
    // Assume first sheet
    const firstSheetName = workbook.SheetNames[0];
    const worksheet = workbook.Sheets[firstSheetName];
    
    // Extract headers (row 1)
    const rawHeaders = XLSX.utils.sheet_to_json(worksheet, {header: 1})[0];
    headers = rawHeaders.filter(h => h); // remove empty
    
    // Extract data
    parsedData = XLSX.utils.sheet_to_json(worksheet);
    
    populateMappingSelects();
    populateFilterSelect();
    
    document.getElementById('mapping-config').classList.remove('hidden');
    initialPlotDone = false; // Reset initial plotting zoom behavior
    
    // Update stats
    document.getElementById('stats').classList.remove('hidden');
    document.getElementById('stat-total').innerText = parsedData.length;
    document.getElementById('stat-visible').innerText = '0';
  };
  
  reader.readAsArrayBuffer(file);
}

function populateMappingSelects() {
  const latSelect = document.getElementById('lat-select');
  const lonSelect = document.getElementById('lon-select');
  const azimuthSelect = document.getElementById('azimuth-select');
  
  latSelect.innerHTML = '';
  lonSelect.innerHTML = '';
  azimuthSelect.innerHTML = '<option value="">-- None (Draw Points Only) --</option>';
  
  const autoDetect = { lat: null, lon: null, az: null };
  const strHeaders = headers.map(h => h.toString().toLowerCase());
  
  // Simple heuristic
  headers.forEach((h, i) => {
    const lowerH = strHeaders[i];
    
    let optL = new Option(h, h);
    let optLo = new Option(h, h);
    let optA = new Option(h, h);
    
    latSelect.add(optL);
    lonSelect.add(optLo);
    azimuthSelect.add(optA);
    
    // Auto-detect basic fields
    if (!autoDetect.lat && (lowerH.includes('lat') || lowerH === 'y')) autoDetect.lat = h;
    if (!autoDetect.lon && (lowerH.includes('lon') || lowerH.includes('long') || lowerH === 'x')) autoDetect.lon = h;
    if (!autoDetect.az && (lowerH.includes('azimuth') || lowerH.includes('azi') || lowerH.includes('dir'))) autoDetect.az = h;
  });
  
  if(autoDetect.lat) latSelect.value = autoDetect.lat;
  if(autoDetect.lon) lonSelect.value = autoDetect.lon;
  if(autoDetect.az) azimuthSelect.value = autoDetect.az;
}

function plotData(e) {
  const latField = document.getElementById('lat-select').value;
  const lonField = document.getElementById('lon-select').value;
  const azimuthField = document.getElementById('azimuth-select').value;
  
  BASE_RADIUS = parseFloat(document.getElementById('radius-input').value) || 150;
  BEAM_WIDTH = parseFloat(document.getElementById('beamwidth-input').value) || 40;
  SECTOR_OPACITY = parseFloat(document.getElementById('opacity-input').value);
  if (isNaN(SECTOR_OPACITY)) SECTOR_OPACITY = 1;
  DOT_SIZE = parseFloat(document.getElementById('dot-size-input').value) || 5;
  RENDER_DOTS_ONLY = document.getElementById('render-dots-only').checked;
  
  if (!latField || !lonField) {
    if(e && e.target && e.target.id === 'plot-btn'){
      alert("Please select Latitude and Longitude columns.");
    }
    return;
  }
  
  // Performance optimization: Detach layerGroup from map before adding thousands of items
  map.removeLayer(layerGroup);
  layerGroup.clearLayers();
  plottedLayers = [];
  
  let bounds = L.latLngBounds();
  let validCount = 0;

  parsedData.forEach(row => {
    const lat = parseFloat(row[latField]);
    const lon = parseFloat(row[lonField]);
    
    if (isNaN(lat) || isNaN(lon)) return;
    
    validCount++;
    let layer;
    
    // Create tooltip lazily (Massive memory optimization for huge files)
    const generateTooltip = () => {
      let tooltipContent = `<div style="font-family:'Outfit';">`;
      Object.keys(row).slice(0, 8).forEach(k => {
        tooltipContent += `<strong>${k}:</strong> ${row[k]}<br>`;
      });
      if(Object.keys(row).length > 8) tooltipContent += `<em>...</em>`;
      tooltipContent += `</div>`;
      return tooltipContent;
    };

    let color = '#3b82f6'; // default primary
    
    if (azimuthField && row[azimuthField] !== undefined && row[azimuthField] !== "" && !RENDER_DOTS_ONLY) {
      const az = parseFloat(row[azimuthField]);
      if (!isNaN(az)) {
        // Draw sector wedge
        layer = createWedge(lat, lon, BASE_RADIUS, az - (BEAM_WIDTH/2), az + (BEAM_WIDTH/2), {
          color: color,
          weight: 0,
          fillColor: color,
          fillOpacity: SECTOR_OPACITY
        });
      } else {
        // Fallback to circle
        layer = L.circleMarker([lat, lon], { radius: DOT_SIZE, color: color, fillColor: color, fillOpacity: SECTOR_OPACITY, weight: 0 });
      }
    } else {
      // Draw point
      layer = L.circleMarker([lat, lon], { radius: DOT_SIZE, color: color, fillColor: color, fillOpacity: SECTOR_OPACITY, weight: 0 });
    }
    
    // Bind tooltip as a function logic wrapper (Lazy eval) so the DOM never allocates 50,000 HTML strings until a user explicitly hovers over a pin!
    layer.bindTooltip(generateTooltip, { className: 'custom-tooltip' });
    layer.addTo(layerGroup);
    
    plottedLayers.push({
      layer: layer,
      data: row
    });
    
    bounds.extend([lat, lon]);
  });
  
  // Performance optimization: Reattach layerGroup to map once
  layerGroup.addTo(map);
  
  recolorLayers(); // Apply color styling if a filter is already selected
  
  const header = document.getElementById('filter-header-select').value;
  if(header) {
    applyFilter();
  } else {
    document.getElementById('stat-visible').innerText = plottedLayers.length;
  }
  
  document.getElementById('filter-controls').classList.remove('hidden');
  document.getElementById('export-controls').classList.remove('hidden');
}

function createWedge(lat, lng, radiusRadius, startAngle, endAngle, options) {
  var points = [];
  points.push([lat, lng]); 
  
  // rough meters to lat/lon ratio
  var rLat = radiusRadius / 111320;
  var rLng = radiusRadius / (111320 * Math.cos(lat * Math.PI / 180));
  
  var numSegments = 12;
  var angleRange = endAngle - startAngle;
  if(angleRange < 0) angleRange += 360;
  
  for(var i = 0; i <= numSegments; i++) {
    var a = startAngle + (angleRange * i / numSegments);
    var mathAngle = 90 - a;
    var rad = mathAngle * Math.PI / 180;
    
    var pLat = lat + rLat * Math.sin(rad);
    var pLng = lng + rLng * Math.cos(rad);
    points.push([pLat, pLng]);
  }
  
  return L.polygon(points, options);
}

function populateFilterSelect() {
  const filterSelect = document.getElementById('filter-header-select');
  filterSelect.innerHTML = '<option value="">-- Select a Header --</option>';
  
  headers.forEach(h => {
    filterSelect.add(new Option(h, h));
  });
}

function handleFilterHeaderSelect(e) {
  const header = e.target.value;
  const container = document.getElementById('filter-values-container');
  const valuesList = document.getElementById('values-list');
  
  if (!header) {
    container.classList.add('hidden');
    recolorLayers(); // Reset to default blue
    return;
  }
  
  // Count distinct value occurrences
  const valueCounts = {};
  parsedData.forEach(r => {
    const v = r[header];
    const strV = (v !== undefined && v !== null) ? String(v) : null;
    if (strV) {
      valueCounts[strV] = (valueCounts[strV] || 0) + 1;
    }
  });
  
  // Extract distinct values
  const distinctValues = [...new Set(parsedData.map(r => r[header]))]
    .filter(val => val !== undefined && val !== null && val !== "")
    .map(String) // Ensure strings
    .sort();
  
  // Generate distinct HSL-based Hex colors
  const colors = generateDistinctHexColors(distinctValues.length);
  valueColors = {};
  
  valuesList.innerHTML = '';
  
  // Create an unrendered DOM fragment structure. This bypasses thousands of reflow calculations!
  const virtualFragment = document.createDocumentFragment();
  
  distinctValues.forEach((val, i) => {
    valueColors[val] = colors[i];
    
    const wrapper = document.createElement('div');
    wrapper.className = 'checkbox-item';
    
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = val;
    cb.className = 'filter-cb';
    cb.checked = true; // Checked by default
    
    cb.addEventListener('change', applyFilter);
    
    const colorPicker = document.createElement('input');
    colorPicker.type = 'color';
    colorPicker.className = 'color-picker';
    colorPicker.value = valueColors[val];
    
    colorPicker.addEventListener('input', (event) => {
      valueColors[val] = event.target.value;
      recolorLayers();
    });
    
    const label = document.createElement('span');
    label.className = 'value-label';
    label.title = val;
    label.textContent = `${val} (${valueCounts[val]})`;
    label.addEventListener('click', () => { 
      cb.click(); 
    });
    
    wrapper.appendChild(cb);
    wrapper.appendChild(colorPicker);
    wrapper.appendChild(label);
    
    // Accumulate silently into memory fragment
    virtualFragment.appendChild(wrapper);
  });
  
  // Blast onto the screen instantaneously in one single hardware cycle
  valuesList.appendChild(virtualFragment);
  
  container.classList.remove('hidden');
  recolorLayers(); // Colorize items on map based on selection
}

function toggleAllCheckboxes(checked) {
  const cbs = document.querySelectorAll('.filter-cb');
  cbs.forEach(cb => {
    if(!cb.parentElement.classList.contains('hidden')) { // only toggle visible ones
      cb.checked = checked;
    }
  });
}

function filterCheckboxList(e) {
  const term = e.target.value.toLowerCase();
  const items = document.querySelectorAll('.checkbox-item');
  
  items.forEach(item => {
    const text = item.textContent.trim().toLowerCase();
    if (text.includes(term)) {
      item.classList.remove('hidden');
    } else {
      item.classList.add('hidden');
    }
  });
}

function applyFilter() {
  const header = document.getElementById('filter-header-select').value;
  if (!header) return;
  
  const checkedCbs = document.querySelectorAll('.filter-cb:checked');
  const allowedValues = new Set();
  
  checkedCbs.forEach(cb => {
    allowedValues.add(cb.value);
  });
  
  // Apply filtering
  let visibleCount = 0;
  
  // Detach group for performance during mass manipulation
  map.removeLayer(layerGroup);
  layerGroup.clearLayers();
  
  plottedLayers.forEach(item => {
    const val = item.data[header];
    const strVal = (val !== undefined && val !== null) ? String(val) : null;
    
    if (strVal && allowedValues.has(strVal)) {
      item.layer.addTo(layerGroup);
      visibleCount++;
    }
  });
  
  // Reattach group in one frame batch
  layerGroup.addTo(map);
  
  document.getElementById('stat-visible').innerText = visibleCount;
}

// Color Utility Functions
function hslToHex(h, s, l) {
  l /= 100;
  const a = s * Math.min(l, 1 - l) / 100;
  const f = n => {
    const k = (n + h / 30) % 12;
    const color = l - a * Math.max(Math.min(k - 3, 9 - k, 1), -1);
    return Math.round(255 * color).toString(16).padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

function generateDistinctHexColors(count) {
  const colors = [];
  for (let i = 0; i < count; i++) {
    // Distribute hue evenly across the wheel
    const hue = (i * (360 / count)) % 360;
    // Saturation 80%, Lightness 60% for distinct vibrant visibility
    colors.push(hslToHex(hue, 80, 60));
  }
  return colors;
}

// Dynamic Recolor System
function recolorLayers() {
  const header = document.getElementById('filter-header-select').value;
  
  plottedLayers.forEach(item => {
    let targetColor = '#3b82f6'; // Fallback / Default Primary Blue
    
    if (header) {
      const val = item.data[header];
      const strVal = (val !== undefined && val !== null) ? String(val) : null;
      if (strVal && valueColors[strVal]) {
        targetColor = valueColors[strVal];
      }
    }
    
    if (item.layer.setStyle) {
      item.layer.setStyle({ 
        color: targetColor, 
        fillColor: targetColor 
      });
    }
  });

  if (rncGeoJsonLayer) {
    rncGeoJsonLayer.eachLayer(layer => {
      let pColor = '#eab308';
      let rncName = layer.feature.properties.RNC;
      if (header && rncName && valueColors[rncName]) {
        pColor = valueColors[rncName];
      }
      if (layer.setStyle) {
        layer.setStyle({
          color: pColor,
          fillColor: pColor
        });
      }
    });
  }

  if (lacGeoJsonLayer) {
    lacGeoJsonLayer.eachLayer(layer => {
      let pColor = '#ef4444'; // Default Red
      let lacName = layer.feature.properties.LAC;
      if (header && lacName && valueColors[lacName]) {
        pColor = valueColors[lacName];
      }
      if (layer.setStyle) {
        layer.setStyle({
          color: pColor,
          fillColor: pColor
        });
      }
    });
  }
}

// KML Processing Pipeline
function getWedgeCoords(lat, lng, radiusRadius, startAngle, endAngle) {
  let coords = [];
  coords.push({lat: lat, lng: lng}); 
  let rLat = radiusRadius / 111320;
  let rLng = radiusRadius / (111320 * Math.cos(lat * Math.PI / 180));
  let numSegments = 12;
  let angleRange = endAngle - startAngle;
  if(angleRange < 0) angleRange += 360;
  for(let i = 0; i <= numSegments; i++) {
    let a = startAngle + (angleRange * i / numSegments);
    let mathAngle = 90 - a;
    let rad = mathAngle * Math.PI / 180;
    let pLat = lat + rLat * Math.sin(rad);
    let pLng = lng + rLng * Math.cos(rad);
    coords.push({lat: pLat, lng: pLng});
  }
  return coords;
}

function generateKMLStr(items) {
  const latField = document.getElementById('lat-select').value;
  const lonField = document.getElementById('lon-select').value;
  const azimuthField = document.getElementById('azimuth-select').value;
  const filterHeader = document.getElementById('filter-header-select').value;

  let kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n<name>Exported_BDD</name>\n`;

  const rncObj = {};
  let cellCounter = 1;

  items.forEach((item) => {
    const row = item.data;
    const lat = parseFloat(row[latField]);
    const lon = parseFloat(row[lonField]);
    if (isNaN(lat) || isNaN(lon)) return;
    
    let rncName = `Unknown RNC`;
    // Attempt to strictly identify RNC, fallback to whatever dynamic filter they are using
    const rncMatch = row['RNC'] || row['rnc'] || row['Rnc'] || row['BSC'] || (filterHeader && row[filterHeader]);
    if (rncMatch) {
        rncName = String(rncMatch);
    }
    
    let siteName = `Unknown Site`;
    const sNameMatch = row['NODEB Name'] || row['NODEB NAME'] || row['NodeB Name'] || row['NODEB'] || row['NodeB'] || row['Site'] || row['SITE'] || row['site_id'] || row['Site Name'] || row['Site_Name'] || row['SiteName'];
    if (sNameMatch) {
        siteName = String(sNameMatch);
    }
    
    if (!rncObj[rncName]) {
      rncObj[rncName] = {};
    }
    if (!rncObj[rncName][siteName]) {
      rncObj[rncName][siteName] = [];
    }
    
    rncObj[rncName][siteName].push(item);
  });

  Object.keys(rncObj).forEach(rncName => {
    kml += `<Folder>\n`;
    kml += `<name>${rncName.replace(/[&<>"']/g,'')}</name>\n`;
    
    const sitesObj = rncObj[rncName];
    
    Object.keys(sitesObj).forEach(siteName => {
      kml += `<Folder>\n`;
      kml += `<name>${siteName.replace(/[&<>"']/g,'')}</name>\n`;
      
      const siteItems = sitesObj[siteName];
      
      if (siteItems.length > 0) {
         const firstLat = parseFloat(siteItems[0].data[latField]);
         const firstLon = parseFloat(siteItems[0].data[lonField]);
         
         kml += `<Placemark>\n`;
         kml += `  <name>${siteName.replace(/[&<>"']/g,'')}</name>\n`;
         kml += `  <Style>\n`;
         kml += `    <IconStyle>\n`;
         kml += `      <color>00ffffff</color>\n`;
         kml += `      <scale>0.5</scale>\n`;
         kml += `      <Icon>\n`;
         kml += `        <href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href>\n`;
         kml += `      </Icon>\n`;
         kml += `    </IconStyle>\n`;
         kml += `    <LabelStyle>\n`;
         kml += `      <color>ffffffff</color>\n`;
         kml += `      <scale>1.2</scale>\n`;
         kml += `    </LabelStyle>\n`;
         kml += `  </Style>\n`;
         kml += `  <Point><coordinates>${firstLon},${firstLat},0</coordinates></Point>\n`;
         kml += `</Placemark>\n`;
      }
      
      siteItems.forEach((item) => {
        const row = item.data;
        const lat = parseFloat(row[latField]);
        const lon = parseFloat(row[lonField]);
        
        kml += `<Placemark>\n`;
        
        let cellName = `Sector ${cellCounter++}`;
        const cNameMatch = row['CELLNAME'] || row['CellName'] || row['cellname'] || row['Cell'] || row['CELL'] || row['cell_name'] || row['Sector'] || row['SECTOR'] || row['Cell Name'] || row['Cell_Name'];
        if (cNameMatch) {
            cellName = String(cNameMatch);
        }
        kml += `<name>${cellName.replace(/[&<>"']/g,'')}</name>\n`;

        kml += `<ExtendedData>\n`;
        Object.keys(row).forEach(k => {
          let v = (row[k] !== undefined && row[k] !== null) ? String(row[k]) : "";
          kml += `<Data name="${String(k).replace(/[&<>"']/g,'')}"><value>${v.replace(/[&<>"']/g,'')}</value></Data>\n`;
        });
        kml += `</ExtendedData>\n`;

        let polyColor = '99f6823b'; 
        if (item.layer && item.layer.options && item.layer.options.fillColor) {
          const hex = item.layer.options.fillColor.replace('#', '');
          let opH = Math.round(SECTOR_OPACITY * 255).toString(16).padStart(2, '0');
          polyColor = `${opH}${hex.substring(4,6)}${hex.substring(2,4)}${hex.substring(0,2)}`;
        }
        kml += `<Style><PolyStyle><color>${polyColor}</color><outline>0</outline></PolyStyle></Style>\n`;

        if (azimuthField && row[azimuthField] !== undefined && row[azimuthField] !== "" && !RENDER_DOTS_ONLY) {
          const az = parseFloat(row[azimuthField]);
          if (!isNaN(az)) {
            const coords = getWedgeCoords(lat, lon, BASE_RADIUS, az - (BEAM_WIDTH/2), az + (BEAM_WIDTH/2));
            kml += `<Polygon><outerBoundaryIs><LinearRing><coordinates>\n`;
            coords.forEach(p => {
               kml += `${p.lng},${p.lat},0 `;
            });
            kml += `${coords[0].lng},${coords[0].lat},0\n`;
            kml += `</coordinates></LinearRing></outerBoundaryIs></Polygon>\n`;
          } else {
            kml += `<Point><coordinates>${lon},${lat},0</coordinates></Point>\n`;
          }
        } else {
          kml += `<Point><coordinates>${lon},${lat},0</coordinates></Point>\n`;
        }

        kml += `</Placemark>\n`;
      });
      
      kml += `</Folder>\n`;
    });
    
    kml += `</Folder>\n`;
  });

  kml += `</Document>\n</kml>`;
  return kml;
}

async function exportKML(isFiltered) {
  let targets = [];
  if (isFiltered) {
    const header = document.getElementById('filter-header-select').value;
    const checkedCbs = document.querySelectorAll('.filter-cb:checked');
    const allowedValues = new Set([...checkedCbs].map(cb => cb.value));
    
    if (header) {
      plottedLayers.forEach(item => {
        const val = item.data[header];
        const strVal = (val !== undefined && val !== null) ? String(val) : null;
        if (strVal && allowedValues.has(strVal)) targets.push(item);
      });
    } else {
      targets = plottedLayers;
    }
  } else {
    targets = plottedLayers;
  }
  
  if (targets.length === 0) {
    alert("No data to export!");
    return;
  }
  
  document.getElementById('export-all-btn').innerText = "...";
  document.getElementById('export-filtered-btn').innerText = "...";
  
  // Generating KMZ using JSZip
  const kmlString = generateKMLStr(targets);
  
  try {
    const zip = new JSZip();
    zip.file("doc.kml", kmlString);
    const blob = await zip.generateAsync({
      type:"blob", 
      compression: "DEFLATE",
      compressionOptions: { level: 6 }
    });
    
    const url = URL.createObjectURL(blob);
    
    const a = document.createElement("a");
    a.href = url;
    a.download = isFiltered ? "filtered_visuals.kmz" : "all_visuals.kmz";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch(err) {
    alert("Error creating KMZ: " + err.message);
  } finally {
    document.getElementById('export-all-btn').innerText = "All KMZ";
    document.getElementById('export-filtered-btn').innerText = "Filtered KMZ";
  }
}

async function exportSitesKML() {
  let targets = plottedLayers;
  
  const header = document.getElementById('filter-header-select').value;
  if (!document.getElementById('filter-controls').classList.contains('hidden') && header) {
    const checkedCbs = document.querySelectorAll('.filter-cb:checked');
    const allowedValues = new Set([...checkedCbs].map(cb => cb.value));
    
    targets = [];
    plottedLayers.forEach(item => {
      const val = item.data[header];
      const strVal = (val !== undefined && val !== null) ? String(val) : null;
      if (strVal && allowedValues.has(strVal)) targets.push(item);
    });
  }

  if (targets.length === 0) {
    alert("No data to export!");
    return;
  }
  
  document.getElementById('export-sites-btn').innerText = "...";

  const latField = document.getElementById('lat-select').value;
  const lonField = document.getElementById('lon-select').value;
  const filterHeader = document.getElementById('filter-header-select').value;

  let kml = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n<name>Exported_Sites_Only</name>\n`;

  const rncObj = {};

  targets.forEach((item) => {
    const row = item.data;
    const lat = parseFloat(row[latField]);
    const lon = parseFloat(row[lonField]);
    if (isNaN(lat) || isNaN(lon)) return;
    
    let rncName = `Unknown RNC`;
    const rncMatch = row['RNC'] || row['rnc'] || row['Rnc'] || row['BSC'] || (filterHeader && row[filterHeader]);
    if (rncMatch) {
        rncName = String(rncMatch);
    }
    
    let siteName = `Unknown Site`;
    const sNameMatch = row['NODEB Name'] || row['NODEB NAME'] || row['NodeB Name'] || row['NODEB'] || row['NodeB'] || row['Site'] || row['SITE'] || row['site_id'] || row['Site Name'] || row['Site_Name'] || row['SiteName'];
    if (sNameMatch) {
        siteName = String(sNameMatch);
    }
    
    if (!rncObj[rncName]) {
      rncObj[rncName] = {};
    }
    
    if (!rncObj[rncName][siteName]) {
      rncObj[rncName][siteName] = item;
    }
  });

  Object.keys(rncObj).forEach(rncName => {
    kml += `<Folder>\n`;
    kml += `<name>${rncName.replace(/[&<>"']/g,'')}</name>\n`;
    
    const sitesObj = rncObj[rncName];
    
    Object.keys(sitesObj).forEach(siteName => {
      const item = sitesObj[siteName];
      const row = item.data;
      const lat = parseFloat(row[latField]);
      const lon = parseFloat(row[lonField]);
      
      let polyColor = 'ff0000ff'; 
      if (item.layer && item.layer.options && item.layer.options.fillColor) {
        const hex = item.layer.options.fillColor.replace('#', '');
        polyColor = `ff${hex.substring(4,6)}${hex.substring(2,4)}${hex.substring(0,2)}`;
      }

      kml += `<Placemark>\n`;
      kml += `  <name>${siteName.replace(/[&<>"']/g,'')}</name>\n`;
      kml += `  <Style>\n`;
      kml += `    <IconStyle>\n`;
      kml += `      <color>${polyColor}</color>\n`;
      kml += `      <scale>1.0</scale>\n`;
      kml += `      <Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon>\n`;
      kml += `    </IconStyle>\n`;
      kml += `    <LabelStyle><scale>1.0</scale></LabelStyle>\n`;
      kml += `  </Style>\n`;
      kml += `  <Point><coordinates>${lon},${lat},0</coordinates></Point>\n`;
      
      kml += `<ExtendedData>\n`;
      Object.keys(row).forEach(k => {
        let v = (row[k] !== undefined && row[k] !== null) ? String(row[k]) : "";
        kml += `<Data name="${String(k).replace(/[&<>"']/g,'')}"><value>${v.replace(/[&<>"']/g,'')}</value></Data>\n`;
      });
      kml += `</ExtendedData>\n`;
      
      kml += `</Placemark>\n`;
    });
    
    kml += `</Folder>\n`;
  });

  kml += `</Document>\n</kml>`;

  try {
    const zip = new JSZip();
    zip.file("doc.kml", kml);
    const blob = await zip.generateAsync({
      type:"blob", 
      compression: "DEFLATE",
      compressionOptions: { level: 6 }
    });
    
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "sites_only.kmz";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch(err) {
    alert("Error creating KMZ: " + err.message);
  } finally {
    document.getElementById('export-sites-btn').innerText = "Export Sites Only KMZ (Dots)";
  }
}
