'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const libraries=[require('xlsx'),require('../functions/node_modules/xlsx')],url='https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz',integrity='sha512-oLDq3jw7AcLqKWH2AhCpVTZl8mf6X2YReP+Neh0SJUzV/BdZYjth94tG5toiMB1PPrYtxOCfaoUCkvtuH+3AJA==';
for(const [i,lib]of libraries.entries()){
 const prefix=i?'functions/':'',manifest=JSON.parse(fs.readFileSync(prefix+'package.json')),lock=JSON.parse(fs.readFileSync(prefix+'package-lock.json'));
 assert.equal(manifest.dependencies.xlsx,url);assert.equal(lock.packages['node_modules/xlsx'].integrity,integrity);assert.equal(lock.packages['node_modules/xlsx'].resolved,url);assert.equal(lib.version,'0.20.3');
 for(const bookType of ['xlsx','biff8','ods','csv']){const wb=lib.utils.book_new(),rows=[['Employee ID','Name','Hours','Code'],['000701','موظف تجريبي',0,'9OR'],['000702','Synthetic',17,'9DA']];lib.utils.book_append_sheet(wb,lib.utils.aoa_to_sheet(rows),'Employees');const encoded=lib.write(wb,{bookType,type:'base64'}),parsed=lib.read(encoded,{type:'base64'}),values=lib.utils.sheet_to_json(parsed.Sheets[parsed.SheetNames[0]],{header:1,defval:''});assert.equal(values[1][1],rows[1][1]);assert.equal(values[1][2],0);assert.equal(values[2][3],'9DA');if(bookType!=='csv')assert.equal(values[1][0],'000701');console.log('PASS '+prefix+bookType+' synthetic import/export preserves Unicode, explicit zero and schedule code');}
}
assert.equal({}.polluted,undefined);console.log('PASS exact official vendor and SRI for both importers; no claim of exhaustive CVE exploit coverage');
