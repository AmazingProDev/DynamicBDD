import pandas as pd
import geopandas as gpd
from shapely.geometry import Point, Polygon
import json

def generate_boundaries(df, col_name, output_file):
    print(f"Generating Convex Hulls by {col_name}...")
    features = []
    
    # Drop rows without Lat, Lon, or the grouping column
    valid_df = df.dropna(subset=['Lat', 'Lon', col_name])
    
    grouped = valid_df.groupby(col_name)
    for name, group in grouped:
        points = [Point(xy) for xy in zip(group.Lon, group.Lat)]
        
        if len(points) < 3:
            print(f"Skipping {name} - not enough points ({len(points)}) to form a polygon")
            continue
            
        g = gpd.GeoSeries(points)
        import warnings
        with warnings.catch_warnings():
            warnings.simplefilter('ignore', DeprecationWarning)
            # Use union_all() if available, else fallback to unary_union
            if hasattr(g, 'union_all'):
                hull = g.union_all().convex_hull
            else:
                hull = g.unary_union.convex_hull
        
        if isinstance(hull, Polygon):
            features.append({
                "type": "Feature",
                "properties": {
                    col_name: str(name)
                },
                "geometry": json.loads(gpd.GeoSeries([hull]).to_json())['features'][0]['geometry']
            })
        else:
            print(f"Skipping {name} - convex hull did not yield a polygon (points might be collinear)")
            
    geojson = {
        "type": "FeatureCollection",
        "features": features
    }
    
    print(f"Writing to {output_file}...")
    with open(output_file, 'w') as f:
        json.dump(geojson, f, indent=2)
    print(f"Done for {col_name}!")

def main():
    print("Reading BDD.xlsx...")
    df = pd.read_excel('BDD.xlsx')
    
    df['Lat'] = pd.to_numeric(df['Lat'], errors='coerce')
    df['Lon'] = pd.to_numeric(df['Lon'], errors='coerce')
    
    generate_boundaries(df, 'RNC', 'rnc_boundaries.geojson')
    generate_boundaries(df, 'LAC', 'lac_boundaries.geojson')

if __name__ == '__main__':
    main()
