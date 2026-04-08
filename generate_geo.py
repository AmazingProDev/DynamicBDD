import pandas as pd
import geopandas as gpd
from shapely.geometry import Point, Polygon
import json

def main():
    # Read Excel file
    print("Reading BDD.xlsx...")
    df = pd.read_excel('BDD.xlsx')
    
    # Drop rows without Lat and Lon
    df = df.dropna(subset=['Lat', 'Lon', 'RNC'])
    
    # Optional: clean up coordinates if any string forms
    df['Lat'] = pd.to_numeric(df['Lat'], errors='coerce')
    df['Lon'] = pd.to_numeric(df['Lon'], errors='coerce')
    df = df.dropna(subset=['Lat', 'Lon'])

    print("Generating Convex Hulls by RNC...")
    # Dictionary to store polygons
    features = []
    
    # Group by RNC
    grouped = df.groupby('RNC')
    for rnc, group in grouped:
        # Create points
        points = [Point(xy) for xy in zip(group.Lon, group.Lat)]
        
        if len(points) < 3:
            print(f"Skipping {rnc} - not enough points ({len(points)}) to form a polygon")
            continue
            
        # Create a MultiPoint and get convex hull
        g = gpd.GeoSeries(points)
        hull = g.unary_union.convex_hull
        
        # If the result is a Polygon (which it usually is for >=3 distinct points)
        if isinstance(hull, Polygon):
            features.append({
                "type": "Feature",
                "properties": {
                    "RNC": str(rnc)
                },
                "geometry": json.loads(gpd.GeoSeries([hull]).to_json())['features'][0]['geometry']
            })
        else:
            print(f"Skipping {rnc} - convex hull did not yield a polygon (points might be collinear)")
            
    # Create GeoJSON FeatureCollection
    geojson = {
        "type": "FeatureCollection",
        "features": features
    }
    
    print("Writing to rnc_boundaries.geojson...")
    with open('rnc_boundaries.geojson', 'w') as f:
        json.dump(geojson, f, indent=2)
        
    print("Done!")

if __name__ == '__main__':
    main()
