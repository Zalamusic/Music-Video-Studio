import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openOrders} from './customer-orders-store.mjs';
const dir=mkdtempSync(join(tmpdir(),'cl-price-'));const path=join(dir,'orders.db');
try {let db=new DatabaseSync(path);db.exec("CREATE TABLE orders(id TEXT PRIMARY KEY,userId TEXT NOT NULL,plan TEXT NOT NULL,renderBudgetUSD REAL NOT NULL,paypalId TEXT UNIQUE,captureId TEXT UNIQUE,payment TEXT,claimed INTEGER DEFAULT 0,jobId TEXT UNIQUE); INSERT INTO orders(id,userId,plan,renderBudgetUSD) VALUES('old','a','{}',20)");db.close();let s=openOrders(path);assert.equal(s.get('old').priceCents,6999);const o=s.create('a',{priceCents:1},20);assert.equal(o.priceCents,6999);s.bind(o.id,'pp');s.close();s=openOrders(path);assert.equal(s.get(o.id).priceCents,6999);assert.throws(()=>s.record(o.id,'pp',{verified:true,status:'COMPLETED',currency:'USD',amountCents:1,captureId:'cap'}),/Invalid payment/);assert.equal(s.get(o.id).payment,null);s.close();console.log('5 price persistence assertions passed');}finally{rmSync(dir,{recursive:true,force:true})}
