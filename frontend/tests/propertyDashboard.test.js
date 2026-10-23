import test from 'node:test';
import assert from 'node:assert/strict';
import { isBrowsableProperty, marketSeries, propertyAssets, quoteChange, isFarmTowerLot, isOnMapProperty, PROPERTY_CATEGORIES } from '../src/game/propertyDashboard.js';

test('property browsing includes completed homes and apartments, excluding shops, land, garages and workshops without mutating saved assets',()=>{
  const properties=['HOME','APARTMENT','SHOP','LAND','SMALL_GARAGE','WORKSHOP'].map(propertyClass=>({propertyClass,developmentStage:propertyClass==='LAND'?'LAND':'BUILT'}));
  assert.deepEqual(properties.filter(isBrowsableProperty).map(p=>p.propertyClass),['HOME','APARTMENT']);
  assert.equal(properties.length,6);
  assert.equal(isBrowsableProperty({propertyClass:'HOME',developmentStage:'LAND'}),false);
  assert.equal(isBrowsableProperty(null),false);
});

test('market chart carries the last actual quote into the requested window without inventing older observations',()=>{
  const market={currentPrice:1800,asOf:'2026-10-21T12:00:00Z',history:[
    {price:1000,recordedAt:'2026-10-19T12:00:00Z'},
    {price:1500,recordedAt:'2026-10-21T10:30:00Z'},
    {price:1800,recordedAt:'2026-10-21T11:30:00Z'}]};
  const hour=marketSeries(market,1);
  assert.equal(hour[0].time,Date.parse('2026-10-21T11:00:00Z'));
  assert.deepEqual(hour.map(p=>p.price),[1500,1800,1800]);
  assert.equal(quoteChange(hour),20);
  const day=marketSeries(market,24);
  assert.equal(day[0].time,Date.parse('2026-10-20T12:00:00Z'));
  assert.deepEqual(day.map(p=>p.price),[1000,1500,1800,1800]);
  const all=marketSeries(market,0);
  assert.equal(all[0].time,Date.parse('2026-10-19T12:00:00Z'));
  assert.deepEqual(all.map(p=>p.price),[1000,1500,1800,1800]);
  assert.equal(quoteChange(all),80);
});

test('new and missing history cannot fabricate a day of changing prices',()=>{
  assert.deepEqual(marketSeries(null),[]);
  const series=marketSeries({currentPrice:1200,asOf:'2026-10-21T12:01:00Z',history:[{price:1200,recordedAt:'2026-10-21T12:00:00Z'}]},24);
  assert.equal(series.length,2);
  assert.equal(series[0].time,Date.parse('2026-10-21T12:00:00Z'));
  assert.deepEqual(series.map(p=>p.price),[1200,1200]);
  assert.equal(quoteChange(series),0);
});

test('assets use current server valuation, exclude sold properties and suspended operating income',()=>{
  const result=propertyAssets([
    {parcelId:'a',status:'ACTIVE',purchasePrice:1000,claimableIncome:25,netIncomePerMinute:10},
    {parcelId:'shop',propertyClass:'SHOP',status:'ACTIVE',purchasePrice:6500,claimableIncome:600,netIncomePerMinute:25},
    {parcelId:'b',status:'SUSPENDED',purchasePrice:500,claimableIncome:5,netIncomePerMinute:50}],
  [{parcelId:'a',price:1400},{parcelId:'b',price:600},{parcelId:'sold',price:10000}]);
  assert.deepEqual(result,{propertyValue:2000,claimable:30,perMinute:10});
});

test('only the whole farm island is browsable and retired farmland stays hidden',()=>{
  assert.equal(isBrowsableProperty({propertyClass:'FARMLAND',developmentStage:'LAND'}),false);
  assert.equal(isBrowsableProperty({propertyClass:'FARM',parcelCode:'FARMISLAND',developmentStage:'BUILT'}),true);
  assert.equal(isBrowsableProperty({propertyClass:'FARM',parcelCode:'FARMISLAND-F01',developmentStage:'BUILT'}),false);
  assert.equal(isBrowsableProperty({propertyClass:'FARM',parcelCode:'FARMTOWER-0003',developmentStage:'BUILT'}),true,'owned farm tower lots show under my property');
  assert.equal(isBrowsableProperty({propertyClass:'LAND',developmentStage:'LAND'}),false);
  assert.deepEqual(propertyAssets([{parcelId:'farm',propertyClass:'FARM',purchasePrice:1200,status:'ACTIVE',netIncomePerMinute:4,claimableIncome:8}],[]),{propertyValue:1200,claimable:8,perMinute:4});
});

test('completed officetel units appear as a separate category and count toward asset income',()=>{
  assert.equal(isBrowsableProperty({propertyClass:'OFFICETEL',developmentStage:'BUILT'}),true);
  assert.equal(isBrowsableProperty({propertyClass:'OFFICETEL',developmentStage:'LAND'}),false);
  assert.deepEqual(propertyAssets([{parcelId:'office',propertyClass:'OFFICETEL',purchasePrice:5200,status:'ACTIVE',netIncomePerMinute:17,claimableIncome:34}],[]),{propertyValue:5200,claimable:34,perMinute:17});
});

test('farm tower lots are the FARM class shown as 텃밭, the legacy whole island is not one', () => {
  assert.equal(PROPERTY_CATEGORIES.FARM, '텃밭');
  assert.equal(isFarmTowerLot({propertyClass:'FARM',parcelCode:'FARMTOWER-0012'}), true);
  assert.equal(isFarmTowerLot({propertyClass:'FARM',parcelCode:'FARMISLAND'}), false);
  assert.equal(isFarmTowerLot({propertyClass:'HOME',parcelCode:'FARMTOWER-0001'}), false);
});

test('only listings with a real building on the map are offered', () => {
  for (const code of ['SONGPA-APT1-101', 'SONGPA-OFT1-602', 'SONGPA-H3-101', 'JONGNO-301']) assert.equal(isOnMapProperty({ parcelCode: code }), true, code);
  for (const code of ['GARDEN-HOME', 'BUKCHON-HOME', 'HANNAM-HOME', 'JONGNO-302', 'JONGNO-501', 'GANGNAM-OFFICE-601', 'GANGNAM-OFFICE-602']) assert.equal(isOnMapProperty({ parcelCode: code }), false, code);
});
