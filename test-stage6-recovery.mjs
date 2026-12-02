import assert from 'node:assert/strict';
import {mountCustomerWebsite} from './customer-website.mjs';
import {openOrders} from './customer-orders-store.mjs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
const root=await mkdtemp(path.join(tmpdir(),'cl-recovery-'));const orders=openOrders(path.join(root,'orders.sqlite'));
try{let release;const blocked=new Promise(r=>release=r);let fail=true;const errors=[];const bridge=mountCustomerWebsite({get(){},post(){}},{orders,root,authenticatedUser:async()=>null,checkout:{},experience:{},prepareOrder:async()=>{},enabled:()=>true,worker:{runOnce:async()=>{await blocked;throw Error('production failure')}},registrationRecords:async()=>{if(fail)throw Error('account unavailable');return [{id:'artist',createdAt:'2026-12-01T00:00:00Z'}]},onError:e=>errors.push(e)});
const production=bridge.productionTick();await bridge.notificationTick();assert.equal(orders.notifications('owner',{owner:true}).length,0);fail=false;await bridge.notificationTick();assert.equal(orders.notifications('owner',{owner:true}).length,1);await bridge.notificationTick();assert.equal(orders.notifications('owner',{owner:true}).length,1);release();await production;assert.equal(errors.length,2);console.log('4 recovery assertions passed');}finally{orders.close();await rm(root,{recursive:true,force:true});}
