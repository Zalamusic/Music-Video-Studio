import assert from 'node:assert/strict';
import {loadAmbienceRegistry} from './intelligence/ambience-registry.mjs';
import {selectAmbience} from './intelligence/ambience.mjs';
const root=process.cwd();
const a=await loadAmbienceRegistry(root);assert.equal(a.length,6);assert.ok(a.every(x=>!x.approved));
const r={sha256:a[0].sha256,visualApproved:true,rightsVerified:true,peopleFree:true,imageUrl:'https://v3b.fal.media/example.jpg'};
for(const patch of [{sha256:'wrong'},{visualApproved:false},{rightsVerified:false},{peopleFree:false},{imageUrl:'https://evil.test/x'},{imageUrl:'http://fal.media/x'}]){const b=await loadAmbienceRegistry(root,{[a[0].id]:{...r,...patch}});assert.ok(b.every(x=>!x.approved));}
const b=await loadAmbienceRegistry(root,{[a[0].id]:r});assert.equal(b.filter(x=>x.approved).length,1);assert.equal(selectAmbience({environment:a[0].environment,catalog:b}).length,1);assert.equal(selectAmbience({environment:'unrelated',catalog:b}).length,0);console.log('Registry: 11 assertions passed (mock URL only)');
