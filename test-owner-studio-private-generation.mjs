import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
test('Studio has direct customer checkout, rights, recovery and progress',async()=>{
 const html=await read('./public/my-studio.html');const js=await read('./public/my-studio.js');
 for(const id of ['generateVideo','audioRights','productionReceipt','generationStatus','resumeGeneration','generationProgress','generatedVideo','downloadGeneratedVideo'])assert.ok(html.includes(`id="${id}"`),id);
 assert.match(html,/id="generateVideo"[^>]*>Create My Video</);
 assert.doesNotMatch(html,/Prepare My Video|Generate Video — Not Enabled/);
 const checkout=await read('./public/customer-production-checkout.js');
 assert.ok(js.includes("import('/customer-production-checkout.js')"));
 assert.ok(js.includes("!song||!lastPhotoFile"));
 assert.ok(checkout.includes("'/api/customer/production'"));
 assert.ok(checkout.includes("audioRightsConfirmed:true"));
 assert.doesNotMatch(checkout,/approve-plan|reviewConfirmed|visualReviewConfirmed/);
 assert.match(js,/resumeProduction/);
});
test('Private owner access uses authenticated session, not first-registered user or browser admin password',async()=>{
 const server=await read('./server.js'),auth=await read('./customer-auth.js'),router=await read('./cutloopz-production-router.mjs');
 assert.match(server,/CUTLOOPZ_OWNER_EMAIL/);assert.match(server,/customerAuthRouter\.authenticatedUser\(req\)/);
 assert.match(auth,/findSession\(req\)\?\.user/);
 assert.match(router,/await authorize\(req\)/);assert.match(router,/Request origin does not match this site/);
 assert.ok(!/id="key"/.test(await read('./public/my-studio.html')));
});
test('Local production starts automatically while external paid approval is preserved',async()=>{
 const router=await read('./cutloopz-production-router.mjs');const adapter=await read('./cutloopz-local-generator-adapter.mjs');
 assert.match(router,/await autoRunner\.start\(job\.id\)/);
 assert.ok(!router.includes("req.body?.approveLocalGeneration!=='yes'"));
 assert.ok(!router.includes("req.body?.confirmLocalClip!=='yes'"));
 assert.ok(!router.includes("req.body?.confirmLocalFullJob!=='yes'"));
 assert.match(router,/req.body\?\.confirmPaidClip!=='yes'/);
 assert.match(adapter,/form\.set\('creativePrompt'/);
});
test('The paid selector uses the approved catalog and scene prompts reach worker',async()=>{
 const html=await read('./public/my-studio.html'),model=await read('./cutloopz-local-model-service.mjs');
 const {SHORT_VIDEO_TIERS,FULL_VIDEO_TIER}=await import('./public/cutloopz-video-pricing.js');
 assert.match(html,/id="fullDuration"/);
 assert.deepEqual(SHORT_VIDEO_TIERS.map(x=>x.seconds),[10,15,20,30,60]);
 assert.equal(FULL_VIDEO_TIER.maxSeconds,360);
 assert.match(model,/CUTLOOPZ_VISUAL_PROMPT:creativePrompt/);
 assert.match(model,/CUTLOOPZ_VIDEO_FORMAT:format/);
});
