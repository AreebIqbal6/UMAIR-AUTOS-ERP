import { BrandMeta, GodamId, Product, ProductCategory, Warehouse } from '../schemas/erpSchemas.js';

export const INITIAL_WAREHOUSES: Warehouse[] = [
  {
    id: '1FA',
    code: '1FA',
    name: '1st Floor A',
    subtitle: 'Godown 1st Floor (A) · Alpha, Aluminium, Prince & Cores',
    accentColor: '#181b20',
    capacityBins: 150,
    cols: 15,
  },
  {
    id: '1FB',
    code: '1FB',
    name: '1st Floor B',
    subtitle: 'Godown 1st Floor (B) · Road 3R, Allwin, Aluminium & Core Max',
    accentColor: '#9a6d16',
    capacityBins: 150,
    cols: 15,
  },
  {
    id: 'BSM',
    code: 'BSM',
    name: 'Basement',
    subtitle: 'Basement Godown · Main Bulk Stock Across All Brands',
    accentColor: '#0d7a4e',
    capacityBins: 240,
    cols: 20,
  },
  {
    id: 'GSA',
    code: 'GSA',
    name: 'Gnd Shop A',
    subtitle: 'Ground Floor Shop A · Madina Plaza Counter',
    accentColor: '#1e4f8a',
    capacityBins: 120,
    cols: 15,
  },
  {
    id: 'GSB',
    code: 'GSB',
    name: 'Gnd Shop B',
    subtitle: 'Ground Floor Shop B · Madina Plaza Counter',
    accentColor: '#b45309',
    capacityBins: 120,
    cols: 15,
  },
  {
    id: 'GSC',
    code: 'GSC',
    name: 'Gnd Shop C',
    subtitle: 'Ground Floor Shop C · Madina Plaza Counter',
    accentColor: '#6d28d9',
    capacityBins: 120,
    cols: 15,
  },
  {
    id: 'KRG',
    code: 'KRG',
    name: 'Korangi',
    subtitle: 'Korangi Shop Stocks · Ravi, Super Tech, Fuji & Silver Cores',
    accentColor: '#be123c',
    capacityBins: 150,
    cols: 15,
  },
];

type RawStockTuple = readonly [
  brand: string,
  itemName: string,
  qty: number,
  categoryOverride?: ProductCategory,
];

// 1) Godown 1st floor (A)
const RAW_1FA_STOCK: readonly RawStockTuple[] = [
  ['Others', '20x20 Assy KMC', 1],

  ['Alpha', '28x25 6R', 1],
  ['Alpha', '28x28 5R', 3],
  ['Alpha', '28x28 6R', 1],
  ['Alpha', '30x25 6R', 1],
  ['Alpha', '30x30 6R', 1],
  ['Alpha', '33x28 6R', 1],
  ['Alpha', '37x31 5R', 2],
  ['Alpha', '37x35 6R', 1],
  ['Alpha', '45x40 5R', 1],
  ['Alpha', '45x45 5R', 2],

  ['Ravi', '29x25 5R', 1],
  ['Ravi', '39x35 5R', 1],

  ['Aluminium Core', '19x23 FF 70mm', 0, 'Aluminium Core'],
  ['Aluminium Core', '20x20 3R 56mm', 1, 'Aluminium Core'],
  ['Aluminium Core', '20x20 FF 70mm', 2, 'Aluminium Core'],
  ['Aluminium Core', '22x25 3R 56mm', 2, 'Aluminium Core'],
  ['Aluminium Core', '22x25 FF 70mm', 1, 'Aluminium Core'],
  ['Aluminium Core', '23x23 5R 70mm', 6, 'Aluminium Core'],
  ['Aluminium Core', '24x24 3R 56mm', 2, 'Aluminium Core'],
  ['Aluminium Core', '24x24 FF 70mm', 2, 'Aluminium Core'],
  ['Aluminium Core', '25x25 3R 56mm', 0, 'Aluminium Core'],
  ['Aluminium Core', '25x25 5R 70mm', 5, 'Aluminium Core'],
  ['Aluminium Core', '26x25 FF 70mm', 2, 'Aluminium Core'],
  ['Aluminium Core', '26x28 3R 56mm', 1, 'Aluminium Core'],
  ['Aluminium Core', '26x28 FF 70mm', 2, 'Aluminium Core'],
  ['Aluminium Core', '28x28 FF 70mm', 1, 'Aluminium Core'],
  ['Aluminium Core', '29x29 FF 70mm', 2, 'Aluminium Core'],
  ['Aluminium Core', 'Rossi 5R Master', 12, 'Aluminium Core'],

  ['Aluminium', 'New Cultus Master', 14, 'Aluminium'],
  ['Aluminium', 'Mehran Master', 12, 'Aluminium'],
  ['Aluminium', 'Old Cultus Master', 8, 'Aluminium'],
  ['Aluminium', '82 Assy', 52, 'Aluminium'],
  ['Aluminium', 'HP Big Transcool', 0, 'Aluminium'],
  ['Aluminium', 'HP Small Trans', 2, 'Aluminium'],
  ['Aluminium', '16x20 Die', 4, 'Aluminium'],
  ['Aluminium', '17x21 Die Cool Care', 1, 'Aluminium'],
  ['Aluminium', 'Coaster 4C Koyo', 0, 'Aluminium'],
  ['Aluminium', 'Kazy Bus Koyo', 1, 'Aluminium'],
  ['Aluminium', 'DF 375 Koyo', 0, 'Aluminium'],
  ['Aluminium', 'FVR 240 Trans', 0, 'Aluminium'],
  ['Aluminium', 'Euro Bus Trans', 0, 'Aluminium'],
  ['Aluminium', 'FM1J ND', 9, 'Aluminium'],
  ['Aluminium', 'Euro Bus Upper (4 Btm)', 4, 'Aluminium'],

  ['Super Loads', '29x25 4R 7Tube', 1],
  ['Super Loads', '37x35 4R', 7],

  ['Road', '23x23 4R FF Road', 0],
  ['Road', '23x25 5R', 1],
  ['Road', '26x22 5R', 2],
  ['Road', '26x25 5R', 0],
  ['Road', '26x25 4R FF Road', 3],
  ['Road', '34x34 5R', 1],
  ['Road', '37x35 5R', 1],

  ['Landhi Classic', '17x19 4R', 4],
  ['Landhi Classic', '22x23 5R', 1],
  ['Landhi Classic', '34x34 5R', 3],

  ['Falcon', 'Fiat 5R', 12],

  ['Atom', 'Rocket', 2],
  ['Atom', '20x20', 1],

  ['Landhi Eng', '29x25 Leak', 1],

  ['Prince', 'Fiat 5R', 1],
  ['Prince', 'Mazda 5R', 2],
  ['Prince', 'Rossi 5R', 1],
  ['Prince', 'Rossi 6R', 1],
  ['Prince', '20x20 5R', 0],
  ['Prince', '21x28 5R', 1],
  ['Prince', '22x20 5R', 1],
  ['Prince', '24x23 5R', 2],
  ['Prince', '24x25 5R', 1],
  ['Prince', '26x22 5R', 0],
  ['Prince', '26x28 5R', 1],
  ['Prince', '28x25 5R', 1],
  ['Prince', '30x18 6R', 1],

  ['King', '23x23 5R', 1],
  ['King', '25x25 5R', 2],
  ['King', '26x25 5R', 1],
  ['King', '28x24 5R', 2],
  ['King', '28x28 6R', 1],

  ['Core Max', 'HP Perkin', 9],
  ['Core Max', 'DJ Perkin', 10],

  ['Scrap', 'Cut Scrap', 3, 'Scrap'],
];

// 2) Godown 1st floor (B)
const RAW_1FB_STOCK: readonly RawStockTuple[] = [
  ['Road', '9x19 2R', 3],
  ['Road', '13x19 3R', 4],
  ['Road', '13x20 3R', 0],
  ['Road', '14x19 3R', 5],
  ['Road', '14x22 3R', 1],
  ['Road', '15x17 3R', 2],
  ['Road', '15x19 3R', 4],
  ['Road', '16x17 3R', 0],
  ['Road', '16x20 3R', 0],
  ['Road', '16x23 3R', 2],
  ['Road', '16x23 3R PP', 1],
  ['Road', '17x25 3R', 0],
  ['Road', '18x19 3R', 7],
  ['Road', '18x20 3R', 1],
  ['Road', '19x16 3R', 4],
  ['Road', '19x20 3R', 2],
  ['Road', '20x20 3R PP', 1],
  ['Road', 'Rocket 3R', 2],
  ['Road', 'Mazda 3R', 0],
  ['Road', '22x23 3R', 2],
  ['Road', '22x25 3R', 3],
  ['Road', '23x20 3R', 0],
  ['Road', '23x25 3R', 2],
  ['Road', '25x25 3R', 2],
  ['Road', '27x25 3R', 3],
  ['Road', '28x28 3R', 4],
  ['Road', '13x19 3R LRC', 2],
  ['Road', '21x13 3R', 0],

  ['King', '14x19 4R ZZ Leak', 1],
  ['King', '14x22 3R', 1],
  ['King', '16x17 3R', 1],

  ['Karachi Allwin', '12x18 3R', 1],
  ['Karachi Allwin', '13x13 3R', 0],
  ['Karachi Allwin', '13x16 3R', 0],
  ['Karachi Allwin', '14x22 3R', 0],
  ['Karachi Allwin', '16x20 3R', 0],
  ['Karachi Allwin', '16x23 3R', 4],
  ['Karachi Allwin', '17x20 3R', 3],
  ['Karachi Allwin', 'Mazda 3R', 1],
  ['Karachi Allwin', '19x20 3R', 6],
  ['Karachi Allwin', '20x20 3R', 0],
  ['Karachi Allwin', '22x20 3R', 3],
  ['Karachi Allwin', '25x22 3R', 1],
  ['Karachi Allwin', '23x23 3R', 1],

  ['Allwin Classic', '19x16 3R 8mm', 1],
  ['Allwin Classic', 'Mazda 3R', 2],

  ['Allwin Pakistan', '14x22 3R', 1],
  ['Allwin Pakistan', '17x21 3R 8mm', 0],
  ['Allwin Pakistan', '19x16 3R', 1],

  ['Grace', '18x20 3R', 9],

  ['Alpha', '13x20 3R', 5],
  ['Alpha', '16x13 3R', 0],
  ['Alpha', '16x16 3R', 0],
  ['Alpha', '16x20 3R', 5],
  ['Alpha', '18x19 3R', 5],
  ['Alpha', '21x18 3R', 2],
  ['Alpha', '21x21 3R', 2],

  ['Golden Landhi', 'Fiat 5R', 11],

  ['Aluminium', 'New Alto Trans', 2, 'Aluminium'],
  ['Aluminium', 'Super Carry Trans', 7, 'Aluminium'],
  ['Aluminium', 'Kabuta 18', 0, 'Aluminium'],
  ['Aluminium', 'EE 90 ND', 1, 'Aluminium'],
  ['Aluminium', 'Hiace 90 Pet ND', 2, 'Aluminium'],
  ['Aluminium', 'Hiace 92 Pet Trans', 0, 'Aluminium'],
  ['Aluminium', 'Hiace 90 Die Trans', 3, 'Aluminium'],
  ['Aluminium', '16x21 Diesel', 5, 'Aluminium'],
  ['Aluminium', 'Shezore Trans', 11, 'Aluminium'],
  ['Aluminium', 'Kia Sportage', 1, 'Aluminium'],
  ['Aluminium', 'Buxa 2HP Trans', 3, 'Aluminium'],
  ['Aluminium', 'Buxa 3HP', 2, 'Aluminium'],
  ['Aluminium', 'Buxa 4HP', 2, 'Aluminium'],
  ['Aluminium', 'New Hiace Pet', 1, 'Aluminium'],
  ['Aluminium', 'Reborn', 0, 'Aluminium'],
  ['Aluminium', 'Prosmatic', 1, 'Aluminium'],
  ['Aluminium', 'XLI MT Mic', 1, 'Aluminium'],
  ['Aluminium', 'XLI AT', 1, 'Aluminium'],
  ['Aluminium', 'City 02 MT Mic', 0, 'Aluminium'],
  ['Aluminium', 'Indus MT', 0, 'Aluminium'],
  ['Aluminium', 'Mini Porter', 2, 'Aluminium'],
  ['Aluminium', 'HO7D Koyocool', 1, 'Aluminium'],
  ['Aluminium', 'HO7D Transcool', 2, 'Aluminium'],
  ['Aluminium', 'Kaze Bus Trans', 2, 'Aluminium'],
  ['Aluminium', '23x25 Truck', 2, 'Aluminium'],
  ['Aluminium', 'FVZ 280 Koyocool', 2, 'Aluminium'],
  ['Aluminium', 'FVR 240 Koyocool', 1, 'Aluminium'],
  ['Aluminium', 'UD 33x28 Trans', 1, 'Aluminium'],
  ['Aluminium', 'UD 30x28 Trans', 1, 'Aluminium'],
  ['Aluminium', 'UD 28x28 Trans', 1, 'Aluminium'],
  ['Aluminium', 'UD 26x28 Trans', 1, 'Aluminium'],
  ['Aluminium', 'FM1J ND W.O.', 1, 'Aluminium'],
  ['Aluminium', 'Perking 35x17 Trans', 1, 'Aluminium'],
  ['Aluminium', 'Daewoo Bus Trans', 1, 'Aluminium'],

  ['Core Max', 'HO7D 5A', 0],
  ['Core Max', 'FM1J W.O.', 0],
  ['Core Max', 'FM1J', 3],
  ['Core Max', 'FM1J Patti Set (Separate)', 1, 'Frame & Patti'],
  ['Core Max', 'FVZ 280 6A', 4],
];

// 3) Basement Godown
const RAW_BSM_STOCK: readonly RawStockTuple[] = [
  ['Aluminium', '82 Silver', 42, 'Aluminium'],
  ['Aluminium', 'Pup Silver Leak', 2, 'Aluminium'],
  ['Aluminium', 'EFI ND Leak', 1, 'Aluminium'],
  ['Aluminium', 'New Cultus ND', 3, 'Aluminium'],
  ['Aluminium', '16x21 DSL Trans', 0, 'Aluminium'],
  ['Aluminium', '17x21 DSL Trans', 3, 'Aluminium'],
  ['Aluminium', 'Fiat Master', 1, 'Aluminium'],
  ['Aluminium', '18x21 Pet Trans', 1, 'Aluminium'],
  ['Aluminium', '18x21 DSL Trans', 5, 'Aluminium'],
  ['Aluminium', 'Prado Pet & DSL', 6, 'Aluminium'],
  ['Aluminium', 'Mazda Silver', 23, 'Aluminium'],
  ['Aluminium', '13x20 Silver Pet', 2, 'Aluminium'],
  ['Aluminium', '26x25 Silver Core', 1, 'Aluminium'],
  ['Aluminium', 'Rossi Master', 0, 'Aluminium'],
  ['Aluminium', 'Rocket Master', 7, 'Aluminium'],
  ['Aluminium', 'Messi Master', 7, 'Aluminium'],
  ['Aluminium', 'Fuso Koyo', 2, 'Aluminium'],
  ['Aluminium', 'CM Perkin', 1, 'Aluminium'],
  ['Aluminium', 'Bus Rad Koyo', 1, 'Aluminium'],
  ['Aluminium', 'FM1J Koyo', 0, 'Aluminium'],
  ['Aluminium', 'Hino Profia 26x29', 2, 'Aluminium'],
  ['Aluminium', 'Fuso Transcool', 2, 'Aluminium'],
  ['Aluminium', 'FAW 260 Trans', 1, 'Aluminium'],
  ['Aluminium', 'FAW 280 Trans', 1, 'Aluminium'],
  ['Aluminium', 'Daewoo 5R ZZ', 1, 'Aluminium'],
  ['Aluminium', 'Daewoo Bus 5R FF', 0, 'Aluminium'],
  ['Aluminium', 'Vigo 2KD', 1, 'Aluminium'],

  ['Assembly', '13x20 3R', 5],

  ['Karachi Allwin', '16x17 4R', 0],
  ['Karachi Allwin', '17x20 4R', 12],
  ['Karachi Allwin', 'MF 240', 8],
  ['Karachi Allwin', '20x20 4R', 1],
  ['Karachi Allwin', '23x23 5R', 2],
  ['Karachi Allwin', '25x25 4R', 5],
  ['Karachi Allwin', '28x28 4R', 5],

  ['Umair China', 'HP', 2],
  ['Umair China', '18x21 DSL', 2],
  ['Umair China', '16x21 DSL', 2],
  ['Umair China', 'FM1J', 1],

  ['Fuji', '22x25 4R FS', 3],
  ['Fuji', '22x25 4R FD', 0],
  ['Fuji', '23x23 4R FS', 1],
  ['Fuji', '23x23 4R FD', 0],
  ['Fuji', '24x25 4R FD', 2],
  ['Fuji', '24x28 4R FD', 1],
  ['Fuji', '26x25 4R FS', 0],
  ['Fuji', '26x25 4R FD', 5],
  ['Fuji', '26x28 4R FS', 0],
  ['Fuji', '26x28 4R FD', 1],
  ['Fuji', '28x28 4R FD', 0],
  ['Fuji', '27x22 4R FD', 0],
  ['Fuji', '27x22 4R FS', 1],
  ['Fuji', '29x25 4R FS', 2],
  ['Fuji', '29x25 4R FD', 1],
  ['Fuji', '31x25 4R FD', 0],
  ['Fuji', '35x28 4R FD', 1],

  ['Loads', 'Fiat 5R', 1],
  ['Loads', '26x25 4R', 6],
  ['Loads', '28x28 4R ZZ', 3],
  ['Loads', '28x28 5R', 6],
  ['Loads', '30x30 5R', 1],

  ['Allwin Classic', 'Pup 2R', 3],
  ['Allwin Classic', 'Mazda 3R', 1],
  ['Allwin Classic', 'Rossi 4R Inl', 4],
  ['Allwin Classic', '20x20 5R TP', 1],
  ['Allwin Classic', '21x21 3R TP', 1],
  ['Allwin Classic', '21x21 3R PP', 1],
  ['Allwin Classic', '23x23 5R 7F', 0],
  ['Allwin Classic', '26x22 5R 7F', 1],
  ['Allwin Classic', '26x25 4R', 6],
  ['Allwin Classic', '26x25 5R 7F', 2],
  ['Allwin Classic', '26x25 5R 6F', 1],

  ['Landhi', 'Shezore 8mm', 5],
  ['Landhi', 'Shezore Assy', 1],
  ['Landhi', 'Mazda 5R', 4],

  ['King', 'CP 14 Assy', 1],
  ['King', '15x19 5R', 2],
  ['King', '16x23 4R', 1],
  ['King', '16x23 4R 6FPI', 4],
  ['King', 'Mazda 5R 6F', 0],
  ['King', 'Mazda 4R ZZ', 3],
  ['King', 'Rocket 5R', 13],
  ['King', 'Rossi 4R Inl', 4],
  ['King', '21x21 5R', 2],
  ['King', '21x28 5R', 0],
  ['King', '22x25 5R', 1],
  ['King', '26x28 5R', 2],
  ['King', '26x25 5R Leak', 1],
  ['King', '28x28 4R ZZ', 2],
  ['King', '29x22 5R', 1],
  ['King', '29x25 5R', 1],
  ['King', '30x19 6R', 1],
  ['King', '32x28 4R', 1],
  ['King', '33x28 4R', 3],
  ['King', '33x28 5R', 3],
  ['King', '35x28 4R', 1],
  ['King', '37x35 4R ZZ', 1],

  ['Prince', '20x20 5R TP', 5],
  ['Prince', 'Rossi 6R', 0],
  ['Prince', '26x25 5R', 2],
  ['Prince', '28x28 5R', 2],

  ['Maxim', 'Messi 240 Assy', 1],
  ['Maxim', 'Messi 240 Gen', 1],

  ['Super Tech', '14x19 4R', 2],
  ['Super Tech', '15x24 4R', 2],
  ['Super Tech', '17x20 4R', 2],
  ['Super Tech', '18x20 4R', 2],
  ['Super Tech', '19x21 4R', 2],
  ['Super Tech', '19x23 4R', 1],
  ['Super Tech', 'Mazda 4R', 1],
  ['Super Tech', '20x20 4R', 2],
  ['Super Tech', '21x21 4R', 1],
  ['Super Tech', '21x28 4R', 0],
  ['Super Tech', '22x21 4R', 2],
  ['Super Tech', '22x23 4R', 0],
  ['Super Tech', '22x25 4R ST', 5],
  ['Super Tech', '23x20 4R ST', 1],
  ['Super Tech', '23x25 4R', 2],
  ['Super Tech', '24x25 4R', 0],
  ['Super Tech', '24x28 4R', 0],
  ['Super Tech', '26x22 4R', 3],
  ['Super Tech', '26x25 4R', 6],
  ['Super Tech', '26x25 4R Leak', 1],
  ['Super Tech', '26x28 4R', 0],
  ['Super Tech', '29x25 4R', 4],
  ['Super Tech', '29x25 4R Assy', 1],
  ['Super Tech', '28x22 4R', 2],
  ['Super Tech', '28x25 4R', 1],
  ['Super Tech', '28x28 4R', 4],
  ['Super Tech', '29x22 4R ST', 2],
  ['Super Tech', '29x27 4R', 0],
  ['Super Tech', '29x29 4R', 0],
  ['Super Tech', '30x30 4R', 0],
  ['Super Tech', '32x28 4R', 1],
  ['Super Tech', '32x32 4R', 2],
  ['Super Tech', '34x30 4R', 0],
  ['Super Tech', '34x34 4R', 0],
  ['Super Tech', '34x25 4R ZZ', 0],
  ['Super Tech', '37x31 4R', 1],

  ['Indus', '40x40 5R', 1],
  ['Indus', '45x45 5R', 0],

  ['Champion', 'Rossi 6R', 3],

  ['Golden', 'Messi 4R', 16],
  ['Golden', '17x20 4R', 4],
  ['Golden', 'Rocket 5R', 0],
  ['Golden', '20x20 TP', 7],
  ['Golden', '25x25 5R', 10],

  ['Landhi Classic', '14x19 4R', 0],
  ['Landhi Classic', '16x17 5R', 4],
  ['Landhi Classic', '16x23 5R', 1],
  ['Landhi Classic', 'Messi 4R', 0],
  ['Landhi Classic', 'Fiat 5R', 2],
  ['Landhi Classic', '17x19 5R', 4],
  ['Landhi Classic', '17x19 4R', 4],
  ['Landhi Classic', '17x20 4R', 0],
  ['Landhi Classic', '18x20 4R', 2],
  ['Landhi Classic', 'Mazda 5R TP', 4],
  ['Landhi Classic', 'Rocket 5R TP', 0],
  ['Landhi Classic', 'Rocket 5R PP', 3],
  ['Landhi Classic', '19.5x20 4R', 0],
  ['Landhi Classic', '20x20 4R', 0],
  ['Landhi Classic', '20x20 5R PP', 1],
  ['Landhi Classic', '20x20 5R TP', 0],
  ['Landhi Classic', '21x21 5R', 8],
  ['Landhi Classic', '21x28 5R', 1],
  ['Landhi Classic', '22x20 5R', 5],
  ['Landhi Classic', '22x25 5R', 3],
  ['Landhi Classic', '23x20 5R', 4],
  ['Landhi Classic', '25x22 5R', 1],
  ['Landhi Classic', '25x25 4R', 3],
  ['Landhi Classic', '25x25 5R', 6],
  ['Landhi Classic', '26x22 5R', 6],
  ['Landhi Classic', '26x25 5R', 0],
  ['Landhi Classic', '26x28 5R', 1],
  ['Landhi Classic', '28x25 5R', 4],
  ['Landhi Classic', '28x14 5R', 2],
  ['Landhi Classic', '28x28 5R', 3],
  ['Landhi Classic', '28x28 4R', 3],
  ['Landhi Classic', '29x25 5R', 2],
  ['Landhi Classic', '30x28 5R', 1],
  ['Landhi Classic', '30x30 5R', 4],
  ['Landhi Classic', '31x15 5R', 7],
  ['Landhi Classic', '31x25 5R', 5],
  ['Landhi Classic', '32x28 5R', 1],
  ['Landhi Classic', '32x31 5R', 13],
  ['Landhi Classic', '34x16 5R', 7],
  ['Landhi Classic', '34x34 5R', 2],
  ['Landhi Classic', '35x35 5R', 2],
  ['Landhi Classic', '36x30 5R Leak', 1],
  ['Landhi Classic', '36x35 5R', 2],
  ['Landhi Classic', '37x35 5R', 1],
  ['Landhi Classic', '39x35 5R', 1],

  ['Ultra Force', 'Messi 4R', 9],

  ['Godoon', '39x35 5R Leak', 1],

  ['Master', 'Mazda', 6],
  ['Master', 'Rocket', 0],
  ['Master', '26x22 5R', 2],
  ['Master', '26x28 5R', 4],
  ['Master', '28x28 4R ZZ', 5],
  ['Master', '29x25 4R ZZ PP', 1],
  ['Master', '29x25 4R ZZ TP', 1],

  ['Allwin Pakistan', 'Mehran Assy', 5],
  ['Allwin Pakistan', 'EFI Assy', 5],
  ['Allwin Pakistan', '16x23 3R 8mm', 3],
  ['Allwin Pakistan', '16x23 3R', 2],
  ['Allwin Pakistan', '21x21 5R', 1],
  ['Allwin Pakistan', '28x28 5R', 1],
  ['Allwin Pakistan', '33x28 5R', 2],

  ['Road', '12x18 3R FF', 3],
  ['Road', '13x16 5R', 2],
  ['Road', '13x19 3R', 5],
  ['Road', '14x21 4R FF', 1],
  ['Road', '16x20 4R TP', 0],
  ['Road', '17x20 3R', 1],
  ['Road', '20x20 3R TP', 1],
  ['Road', 'Rossi 5R', 5],
  ['Road', 'Rossi 6R', 5],
  ['Road', '20x20 4R TP', 5],
  ['Road', '21x21 5R', 0],
  ['Road', '23x20 5R', 3],
  ['Road', '23x23 5R', 6],
  ['Road', '23x25 5R', 1],
  ['Road', '25x22 5R', 2],
  ['Road', '26x28 5R', 2],
  ['Road', '27x26 5R', 2],
  ['Road', '28x25 5R', 2],
  ['Road', '28x28 5R', 2],
  ['Road', '28x28 4R FF', 3],
  ['Road', '29x25 5R', 0],
  ['Road', '30x30 5R', 1],
  ['Road', '31x25 5R', 0],
  ['Road', '32x31 4R', 3],
  ['Road', '33x28 5R', 3],
  ['Road', '34x16 5R', 2],
  ['Road', '34x30 5R', 2],
  ['Road', '36x18 5R', 0],
  ['Road', '36x30 5R', 0],
  ['Road', '36x36 5R', 1],
  ['Road', '37x31 5R', 3],
  ['Road', '40x20 5R', 0],

  ['Awami', '13x19 5R', 1],
  ['Awami', '20x20 5R TP', 2],

  ['Ravi', '15x19 5R', 1],
  ['Ravi', '15x24 5R', 0],
  ['Ravi', 'Messi 4R 7F', 1],
  ['Ravi', '26x22 5R', 1],
  ['Ravi', '26x25 5R', 0],
  ['Ravi', '26x28 5R', 1],
  ['Ravi', '28x28 5R', 0],
  ['Ravi', '29x25 4R FF', 1],
  ['Ravi', '30x30 5R', 0],
  ['Ravi', '32x31 5R', 0],
  ['Ravi', '42x40 5R', 1],

  ['Super Loads', 'Fiat 5R', 1],
  ['Super Loads', '22x20 4R', 1],
  ['Super Loads', '22x23 4R', 1],
  ['Super Loads', '22x25 4R 53', 2],
  ['Super Loads', '22x25 4R', 1],
  ['Super Loads', '26x22 4R', 2],
  ['Super Loads', '26x25 4R', 9],
  ['Super Loads', '26x25 4R 53T', 2],
  ['Super Loads', '26x25 4R B', 1],

  ['Grace', '19x20 4R', 3],
  ['Grace', '20x20 4R', 3],
  ['Grace', '21x20 4R', 4],
  ['Grace', '21x28 4R', 1],
  ['Grace', '22x25 4R', 5],
  ['Grace', '23x23 4R', 7],
  ['Grace', '23x25 4R', 1],
  ['Grace', '24x28 4R', 1],
  ['Grace', '25x22 4R', 0],
  ['Grace', '25x25 4R', 4],
  ['Grace', '26x25 4R', 5],
  ['Grace', '26x25 5R PP', 1],
  ['Grace', '26x22 4R', 0],
  ['Grace', '26x28 4R', 3],
  ['Grace', '28x28 4R', 2],
  ['Grace', '27x26 4R', 1],
  ['Grace', '24x25 4R', 2],
  ['Grace', '25x25 4R', 1],
  ['Grace', '29x25 4R', 0],
  ['Grace', '30x30 4R', 2],
  ['Grace', '31x25 4R', 1],
  ['Grace', '32x31 4R', 1],

  ['Alpha', '17x19 5R', 1],
  ['Alpha', 'Rossi 5R', 2],
  ['Alpha', 'Rocket 5R', 14],
  ['Alpha', '21x22 5R', 0],
  ['Alpha', '21x28 5R', 3],
  ['Alpha', '23x25 5R', 1],
  ['Alpha', '24x28 5R', 2],
  ['Alpha', '26x25 5R', 1],
  ['Alpha', '26x28 5R', 1],
  ['Alpha', '28x24 5R', 2],
  ['Alpha', '30x30 5R', 1],
  ['Alpha', '32x31 5R', 0],
  ['Alpha', '34x34 5R', 1],
  ['Alpha', '37x31 5R', 2],
  ['Alpha', '37x30 5R', 1],
  ['Alpha', '37x35 5R', 0],
  ['Alpha', '39x33 5R', 1],
  ['Alpha', '42x40 5R', 0],
  ['Alpha', '45x40 5R', 0],
  ['Alpha', '45x45 5R', 1],
  ['Alpha', '25x25 6R', 1],
  ['Alpha', '30x30 6R', 1],
  ['Alpha', '32x32 6R', 1],
  ['Alpha', '36.5x34.5 6R', 1],
  ['Alpha', '37x31 6R', 0],
  ['Alpha', '37x35 6R', 2],
  ['Alpha', '42x40 6R', 1],

  ['Atom', 'Mazda 5R 6FPI', 0],

  ['Shark', '26x25 4R', 3],

  ['Caterpillar', '23x23 5R', 2],
  ['Caterpillar', '25x25 5R', 7],
  ['Caterpillar', '26x25 5R', 4],
  ['Caterpillar', '26x28 5R', 2],
  ['Caterpillar', '28x28 5R', 1],
  ['Caterpillar', '33x28 5R', 1],
  ['Caterpillar', '32x28 5R', 1],

  ['Karachi Allwin', 'Rossi 6R B', 1],

  ['Falcon', '16x17 4R', 0],
  ['Falcon', '17x20 4R', 5],
  ['Falcon', 'Fiat 4R', 6],
  ['Falcon', 'Rocket 5R', 2],
  ['Falcon', '25x25 5R', 1],
  ['Falcon', '28x28 5R 7FPI Plate', 1],
  ['Falcon', '37x35 5R', 2],
  ['Falcon', '40x40 5R', 0],
  ['Falcon', '45x40 5R', 1],

  ['Others', 'Daba Frame', 3, 'Frame & Patti'],
  ['Others', 'Fiat Chota', 9, 'Frame & Patti'],
  ['Others', 'Fiat 640 Frame', 4, 'Frame & Patti'],
  ['Others', 'Shezore Patti (Set)', 20, 'Frame & Patti'],
  ['Others', 'Messi Frame', 1, 'Frame & Patti'],
  ['Others', 'Mazda Patti (Set)', 20, 'Frame & Patti'],
  ['Others', 'Hino Patti (Set)', 11, 'Frame & Patti'],
  ['Others', 'Rossi Patti (Boray)', 4, 'Frame & Patti'],
  ['Others', 'Commando Patti (Set)', 100, 'Frame & Patti'],
  ['Others', 'Coolant (Cartons)', 9, 'Coolant & Misc'],
];

// 7) Shop Stocks in Korangi (2/12/2026)
const RAW_KRG_STOCK: readonly RawStockTuple[] = [
  ['Falcon', '35x35 5R', 1],
  ['Falcon', '25x25 4R', 6],
  ['Falcon', '28x28 4R', 4],
  ['Falcon', '22x25 4R', 3],
  ['Falcon', '34x35 5R', 2],
  ['Falcon', '45x45 5R', 1],

  ['Indus', '34x34 5R', 1],

  ['King', '35x28 4R ZZ', 4],

  ['Ravi', '15 3/4x17 1/2 5R', 3],
  ['Ravi', '17x20 5R', 5],
  ['Ravi', '18x20 5R', 3],
  ['Ravi', '21x28 5R', 2],
  ['Ravi', '25x25 5R', 5],
  ['Ravi', '28x28 5R', 6],
  ['Ravi', '30x30 5R', 2],
  ['Ravi', '31x15 5R', 2],
  ['Ravi', '31x25 5R', 2],
  ['Ravi', '33x28 5R', 2],
  ['Ravi', '34x34 3/8 5R', 1],
  ['Ravi', '37x35 5R', 2],
  ['Ravi', '39x35 5R', 1],
  ['Ravi', '40x40 5R', 1],
  ['Ravi', '45x40 5R', 1],
  ['Ravi', '45x45 5R', 4],

  ['King', '18 3/4x23 1/8 5R', 10],
  ['King', '20 1/4x17 6R Full Fin 6FPI', 9],

  ['Mazda Patti', 'Mazda Patti', 398, 'Frame & Patti'],

  ['Allwin', '9 1/2x16 1/4 3R PP', 3],
  ['Allwin', '14x21 1/8 3R', 5],
  ['Allwin', '15 3/4x17 1/2 3R', 3],
  ['Allwin', '17 3/4x17 1/2 3R PP', 3],
  ['Allwin', '21x20 5/8 3R PP', 3],

  ['Alpha', '25x25 1/8 5R', 5],

  ['Landhi Classic', '30x30 5R', 5],
  ['Landhi Classic', '37x35 5R', 2],

  ['Silver Core', '19x23', 5, 'Aluminium Core'],
  ['Silver Core', '22x25', 5, 'Aluminium Core'],
  ['Silver Core', '24x24', 5, 'Aluminium Core'],
  ['Silver Core', '20x20', 5, 'Aluminium Core'],
  ['Silver Core', '29x29', 5, 'Aluminium Core'],
  ['Silver Core', '26x28', 5, 'Aluminium Core'],
  ['Silver Core', '26x25', 5, 'Aluminium Core'],

  ['Super Tech', '21x28 4R', 2],
  ['Super Tech', '22x20 4R', 2],
  ['Super Tech', '23x25 4R', 3],
  ['Super Tech', '23 1/2x23 3/4 4R', 7],
  ['Super Tech', '24x28 4R', 1],
  ['Super Tech', '25x22 4R', 4],
  ['Super Tech', '25x25 4R', 3],
  ['Super Tech', '28x22 4R', 2],
  ['Super Tech', '32x28 4R', 2],

  ['Fuji', '26x25 4R FD', 13],
  ['Fuji', '29x25 4R FS', 5],
  ['Fuji', '23x23 4R FS', 5],
];

const WAREHOUSE_FEEDS: readonly { godamId: GodamId; rows: readonly RawStockTuple[]; date: string }[] = [
  { godamId: '1FA', rows: RAW_1FA_STOCK, date: '2026-12-02' },
  { godamId: '1FB', rows: RAW_1FB_STOCK, date: '2026-12-02' },
  { godamId: 'BSM', rows: RAW_BSM_STOCK, date: '2026-12-02' },
  { godamId: 'KRG', rows: RAW_KRG_STOCK, date: '2026-12-02' },
];

function inferSizeAndRows(itemName: string): { size: string; rows?: string } {
  const rowMatch = itemName.match(/\b(\d)R\b/i);
  const rows = rowMatch ? `${rowMatch[1]} Row` : undefined;
  const dimMatch = itemName.match(/\b(\d+(?:[./]\d+|\s+\d+\/\d+)?x\d+(?:\s+\d+\/\d+)?)\b/i);
  if (dimMatch) {
    return { size: dimMatch[1], rows };
  }
  return { size: 'Standard', rows };
}

function estimatePlaceholderPricing(
  brand: string,
  itemName: string,
  category: ProductCategory,
  rows?: string
): { avgCost: number; sellPrice: number; kgPerPc: number; reorderPoint: number } {
  let avgCost = 28000;
  let sellPrice = 33000;
  let kgPerPc = 12;
  let reorderPoint = 2;

  if (category === 'Scrap') {
    avgCost = 1500;
    sellPrice = 2000;
    kgPerPc = 5;
    reorderPoint = 1;
  } else if (category === 'Coolant & Misc') {
    avgCost = 4500;
    sellPrice = 5500;
    kgPerPc = 10;
    reorderPoint = 3;
  } else if (category === 'Frame & Patti') {
    const isLoosePatti = brand === 'Mazda Patti' && itemName === 'Mazda Patti';
    avgCost = isLoosePatti ? 350 : 1200;
    sellPrice = isLoosePatti ? 500 : 1600;
    kgPerPc = isLoosePatti ? 0.5 : 2;
    reorderPoint = isLoosePatti ? 50 : 5;
  } else if (category === 'Aluminium Core') {
    avgCost = 21000;
    sellPrice = 25000;
    kgPerPc = 7;
  } else if (category === 'Aluminium') {
    avgCost = 18500;
    sellPrice = 22000;
    kgPerPc = 6;
    reorderPoint = 3;
  } else if (rows === '2 Row') {
    avgCost = 15000;
    sellPrice = 18000;
    kgPerPc = 8;
  } else if (rows === '3 Row') {
    avgCost = 23000;
    sellPrice = 27000;
    kgPerPc = 10;
  } else if (rows === '4 Row') {
    avgCost = 34000;
    sellPrice = 39500;
    kgPerPc = 13;
  } else if (rows === '5 Row') {
    avgCost = 46000;
    sellPrice = 53000;
    kgPerPc = 17;
  } else if (rows === '6 Row') {
    avgCost = 58000;
    sellPrice = 66000;
    kgPerPc = 21;
  }

  if (/\bleak\b/i.test(itemName)) {
    avgCost = Math.max(500, Math.round((avgCost * 0.65) / 500) * 500);
    sellPrice = Math.max(800, Math.round((sellPrice * 0.65) / 500) * 500);
  }

  return { avgCost, sellPrice, kgPerPc, reorderPoint };
}

function slugifyPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

const BRAND_SKU_CODES: Record<string, string> = {
  King: 'KI',
  Alpha: 'AL',
  Ravi: 'RA',
  Road: 'RO',
  Fuji: 'FU',
  'Super Tech': 'ST',
  'Super Loads': 'SL',
  'Landhi Classic': 'LC',
  Landhi: 'LN',
  'Landhi Eng': 'LE',
  'Karachi Allwin': 'KA',
  'Allwin Classic': 'AC',
  'Allwin Pakistan': 'AP',
  Allwin: 'AW',
  Aluminium: 'AM',
  'Aluminium Core': 'AX',
  'Silver Core': 'SC',
  Falcon: 'FA',
  Prince: 'PR',
  Grace: 'GR',
  Master: 'MS',
  Caterpillar: 'CT',
  'Core Max': 'CM',
  Golden: 'GD',
  'Golden Landhi': 'GL',
  Loads: 'LD',
  Indus: 'IN',
  Atom: 'AT',
  Awami: 'AV',
  Champion: 'CH',
  'Ultra Force': 'UF',
  Godoon: 'GO',
  Shark: 'SH',
  Maxim: 'MX',
  'Umair China': 'UC',
  Assembly: 'AS',
  'Mazda Patti': 'MP',
  Scrap: 'SR',
  Others: 'OT',
};

export function getBrandInitialCode(brand: string, usedCodes?: Set<string>): string {
  const mapped = BRAND_SKU_CODES[brand];
  let base = mapped ?? '';
  if (!base) {
    const words = brand.trim().split(/\s+/).filter(Boolean);
    if (words.length >= 2) {
      base = words
        .slice(0, 3)
        .map((w) => w.replace(/[^A-Za-z0-9]/g, '')[0] ?? '')
        .join('')
        .toUpperCase();
    } else {
      const cleaned = brand.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      base = cleaned.length >= 2 ? cleaned.slice(0, 2) : cleaned.padEnd(2, 'X');
    }
  }
  if (!base) base = 'BR';
  if (!usedCodes || !usedCodes.has(base)) {
    usedCodes?.add(base);
    return base;
  }
  const cleaned = brand.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleaned.length >= 3 && !usedCodes.has(cleaned.slice(0, 3))) {
    const three = cleaned.slice(0, 3);
    usedCodes.add(three);
    return three;
  }
  let seq = 2;
  while (usedCodes.has(`${base}${seq}`)) seq += 1;
  const unique = `${base}${seq}`;
  usedCodes.add(unique);
  return unique;
}

function getBrandCode(brand: string): string {
  return getBrandInitialCode(brand);
}

export function generateSmartSku(brand: string, itemName: string, usedSkus: Set<string>): string {
  const prefix = getBrandCode(brand);
  const dimMatch = itemName.match(
    /(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?)\s*x\s*(\d+(?:\.\d+)?(?:\s+\d+\/\d+)?)/i
  );

  let core = '';
  if (dimMatch) {
    const cleanDim = (raw: string) =>
      raw
        .trim()
        .replace(/\s+(\d+)\/(\d+)/g, '$1$2')
        .replace(/\./g, '');
    core = `${cleanDim(dimMatch[1])}${cleanDim(dimMatch[2])}`;
  } else {
    const tokens = itemName
      .replace(/\b\dR\b/gi, '')
      .replace(/[^A-Za-z0-9\s]/g, ' ')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    core = tokens
      .slice(0, 2)
      .map((t) => t.toUpperCase())
      .join('')
      .slice(0, 8);
  }
  if (!core) core = 'ITEM';

  const rowMatch = itemName.match(/\b(\d)R\b/i);
  const rowTag = rowMatch ? `${rowMatch[1]}R` : '';
  const qualTags: string[] = [];
  if (/\bleak\b/i.test(itemName)) qualTags.push('LK');
  for (const tag of ['ZZ', 'PP', 'TP', 'FF', 'FS', 'FD', 'LRC']) {
    if (new RegExp(`\\b${tag}\\b`, 'i').test(itemName)) {
      qualTags.push(tag);
    }
  }
  if (/\bassy\b/i.test(itemName)) qualTags.push('AS');
  if (/\bmaster\b/i.test(itemName)) qualTags.push('MS');
  if (/\bnd\b/i.test(itemName)) qualTags.push('ND');
  if (/\btrans(?:cool)?\b/i.test(itemName)) qualTags.push('TR');
  const fpiMatch = itemName.match(/\b(\d+F(?:PI)?)\b/i);
  if (fpiMatch) qualTags.push(fpiMatch[1].toUpperCase());
  const mmMatch = itemName.match(/\b(\d+MM)\b/i);
  if (mmMatch) qualTags.push(mmMatch[1].toUpperCase());

  const qualStr = qualTags.slice(0, 2).join('');
  const candidates: string[] = [`${prefix}-${core}`];
  if (rowTag) candidates.push(`${prefix}-${core}-${rowTag}`);
  if (qualStr) candidates.push(`${prefix}-${core}-${qualStr}`);
  if (rowTag && qualStr) candidates.push(`${prefix}-${core}-${rowTag}${qualStr}`);

  for (const c of candidates) {
    if (!usedSkus.has(c)) {
      usedSkus.add(c);
      return c;
    }
  }

  let seq = 2;
  const fallbackBase = rowTag ? `${prefix}-${core}-${rowTag}` : `${prefix}-${core}`;
  while (usedSkus.has(`${fallbackBase}-${seq}`)) {
    seq += 1;
  }
  const uniqueSku = `${fallbackBase}-${seq}`;
  usedSkus.add(uniqueSku);
  return uniqueSku;
}

function compileCatalog(): {
  products: Product[];
  totalsByWarehouse: Record<GodamId, number>;
} {
  const emptyMap = (): Record<GodamId, number> =>
    Object.fromEntries(INITIAL_WAREHOUSES.map((w) => [w.id, 0]));

  const skuMap = new Map<
    string,
    {
      brand: string;
      name: string;
      category: ProductCategory;
      stockByGodam: Record<GodamId, number>;
      batches: Product['batches'];
    }
  >();

  const totalsByWarehouse = emptyMap();

  for (const feed of WAREHOUSE_FEEDS) {
    for (const [brand, itemName, qty, categoryOverride] of feed.rows) {
      totalsByWarehouse[feed.godamId] = (totalsByWarehouse[feed.godamId] || 0) + qty;
      const key = `${brand.toLowerCase()}::${itemName.toLowerCase()}`;
      let entry = skuMap.get(key);
      if (!entry) {
        entry = {
          brand,
          name: itemName,
          category: categoryOverride ?? 'Radiator',
          stockByGodam: emptyMap(),
          batches: [],
        };
        skuMap.set(key, entry);
      }
      entry.stockByGodam[feed.godamId] = (entry.stockByGodam[feed.godamId] || 0) + qty;
      if (qty > 0) {
        entry.batches.push({
          id: `b-${feed.godamId.toLowerCase()}-${skuMap.size}-${entry.batches.length + 1}`,
          date: feed.date,
          godam: feed.godamId,
          qty,
          unitCost: 0, // populated below once placeholder cost is resolved
        });
      }
    }
  }

  const products: Product[] = [];
  const usedSkus = new Set<string>();
  let idx = 0;
  for (const entry of skuMap.values()) {
    const { size, rows } = inferSizeAndRows(entry.name);
    const pricing = estimatePlaceholderPricing(entry.brand, entry.name, entry.category, rows);
    const id = `p-${slugifyPart(entry.brand)}-${slugifyPart(entry.name)}-${idx + 1}`;
    const batches = entry.batches.map((b) => ({ ...b, unitCost: pricing.avgCost }));

    const totalQty = Object.values(entry.stockByGodam).reduce((s, q) => s + q, 0);
    const smartReorder =
      entry.category === 'Scrap'
        ? 0
        : totalQty <= 0
          ? 0
          : totalQty <= 4
            ? 1
            : totalQty <= 14
              ? 2
              : 4;
    products.push({
      id,
      sku: generateSmartSku(entry.brand, entry.name, usedSkus),
      brand: entry.brand,
      name: entry.name,
      category: entry.category,
      size,
      rows,
      unitMode: 'pc',
      avgCost: pricing.avgCost,
      sellPrice: pricing.sellPrice,
      kgPerPc: pricing.kgPerPc,
      reorderPoint: smartReorder,
      stockByGodam: entry.stockByGodam,
      batches,
    });
    idx += 1;
  }

  products.sort((a, b) => a.brand.localeCompare(b.brand) || a.name.localeCompare(b.name));

  return { products, totalsByWarehouse };
}

const COMPILED_CATALOG = compileCatalog();

export const INITIAL_PRODUCTS: Product[] = COMPILED_CATALOG.products;
export const CATALOG_EXPECTED_TOTALS: Record<GodamId, number> = COMPILED_CATALOG.totalsByWarehouse;
export const INITIAL_BRANDS: string[] = [...new Set(INITIAL_PRODUCTS.map((p) => p.brand))].sort();

export const INITIAL_BRAND_CONFIGS: Record<string, BrandMeta> = (() => {
  const used = new Set<string>();
  return Object.fromEntries(
    INITIAL_BRANDS.map((brandName) => {
      const brandProducts = INITIAL_PRODUCTS.filter((p) => p.brand === brandName);
      const sizes = [...new Set(brandProducts.map((p) => p.size).filter(Boolean))].slice(0, 24);
      const finTypes: BrandMeta['finTypes'] = brandProducts.some((p) =>
        /\b(ff|flat)\b/i.test(p.name)
      )
        ? ['ZigZag', 'Flat Fin']
        : ['ZigZag'];
      const code = getBrandInitialCode(brandName, used);
      const finRowConfig: BrandMeta['finRowConfig'] = {};
      for (const ft of finTypes) {
        finRowConfig[ft] = { minRows: 2, maxRows: 8 };
      }
      return [
        brandName,
        {
          name: brandName,
          code,
          finTypes,
          minRows: 2,
          maxRows: 8,
          finRowConfig,
          sizes,
        },
      ];
    })
  );
})();
