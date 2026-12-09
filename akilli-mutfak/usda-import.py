"""Produce candidate records from official USDA FoodData Central SR Legacy CSV ZIP.
No network, no guessed matches, no silent application. Review every candidate in app.
"""
import argparse,csv,io,json,zipfile,re
from pathlib import Path

def normalize(x): return ' '.join(re.findall(r'[a-z0-9]+',x.lower()))
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('zip',type=Path);p.add_argument('--out',type=Path,default=Path('usda-adaylar.json'));p.add_argument('--mapping',type=Path);a=p.parse_args()
 query_str=(Path(__file__).parent/'release.js').read_text(encoding='utf-8').split('const FDC_QUERIES={',1)[1].split('};',1)[0]
 queries=dict(re.findall(r"(\w+):'([^']*)'",query_str)); explicit=json.loads(a.mapping.read_text(encoding='utf-8')) if a.mapping else {}
 if not isinstance(explicit,dict) or any(k not in queries or type(v) is not int or v<=0 for k,v in explicit.items()):raise ValueError('Mapping must contain known food codes and positive FDC IDs')
 units={1008:'KCAL',1003:'G',1005:'G',1004:'G',1079:'G',1093:'MG'}
 with zipfile.ZipFile(a.zip) as z:
  def rows(name):
   found=[n for n in z.namelist() if Path(n).name==name]
   if len(found)!=1:raise ValueError(f'Expected exactly one {name}')
   with z.open(found[0]) as f:yield from csv.DictReader(io.TextIOWrapper(f,encoding='utf-8-sig'))
  foods={int(x['fdc_id']):x for x in rows('food.csv') if x['data_type']=='sr_legacy_food'}
  nutrient={int(x['id']):x['unit_name'].upper() for x in rows('nutrient.csv') if int(x['id']) in units}
  if nutrient!=units:raise ValueError('Unexpected nutrient units')
  chosen={};miss=[]
  for k,q in queries.items():
   if k in explicit: matches=[explicit[k]] if explicit[k] in foods else []
   else:matches=[i for i,x in foods.items() if normalize(x['description'])==normalize(q)]
   if len(matches)==1:chosen[k]=matches[0]
   else:miss.append({'food':k,'query':q,'reason':'no unique exact match'})
  vals={i:[] for i in chosen.values()}
  for x in rows('food_nutrient.csv'):
   i,n=int(x['fdc_id']),int(x['nutrient_id']);
   if i not in vals or n not in units or not x['amount']:continue
   vals[i].append({'nutrient':{'id':n,'unitName':units[n]},'amount':float(x['amount'])})
  result=[]
  for k,i in chosen.items():
   if sorted(x['nutrient']['id'] for x in vals[i])!=sorted(units):miss.append({'food':k,'query':queries[k],'reason':'missing or duplicate nutrient'});continue
   result.append({'food':k,'record':{'fdcId':i,'description':foods[i]['description'],'dataType':'SR Legacy','foodNutrients':vals[i]}})
 a.out.write_text(json.dumps(result,ensure_ascii=False,indent=2,allow_nan=False),encoding='utf-8');a.out.with_suffix('.unmatched.json').write_text(json.dumps(miss,ensure_ascii=False,indent=2),encoding='utf-8');print(f'{len(result)} candidates, {len(miss)} unresolved. Review each candidate before applying.')
if __name__=='__main__':main()
