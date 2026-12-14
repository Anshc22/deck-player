'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const allowance=require('../../main-modules/ai-allowance');
const OPENROUTER={provider:'openrouter',base:'https://openrouter.ai/api/v1'};

test('the OpenRouter key endpoint is only used for the OpenRouter endpoint',()=>{
  assert.equal(allowance.endpoint(OPENROUTER),'https://openrouter.ai/api/v1/key');
  assert.equal(allowance.endpoint({provider:'openrouter',base:'https://openrouter.ai/api/v1/chat'}),null);
  assert.equal(allowance.endpoint({provider:'openrouter',base:'http://openrouter.ai/api/v1'}),null);
  assert.equal(allowance.endpoint({provider:'opencode-go',base:'https://opencode.ai/zen/go/v1'}),'https://opencode.ai/zen/go/v1/usage');
  assert.equal(allowance.endpoint({provider:'openai',base:'https://api.openai.com/v1'}),null);
});

test('an OpenRouter key without a budget limit reports the spend, not a false zero',()=>{
  const out=allowance.normalize('openrouter',{data:{limit:null,limit_remaining:null,usage:9.222665295,limit_reset:null,is_free_tier:false}});
  assert.equal(out.balances.length,1);
  assert.equal(out.balances[0].remaining,null);
  assert.equal(out.balances[0].unlimited,true);
  assert.match(out.balances[0].detail,/Spent 9\.22 USD/);
  assert.match(out.note,/No budget limit on this key/);
});

test('a limited OpenRouter key reports the remaining budget',()=>{
  const out=allowance.normalize('openrouter',{data:{limit:100,limit_remaining:40,usage:60,limit_reset:'2026-12-01T00:00:00Z'}});
  assert.equal(out.balances[0].remaining,40);
  assert.equal(out.balances[0].limit,100);
  assert.equal(out.balances[0].unlimited,false);
  assert.match(out.balances[0].detail,/Spent 60\.00 USD/);
  assert.match(out.balances[0].detail,/Resets/);
  assert.match(out.note,/budget, not the account wallet/);
});

test('the allowance read sends the key once and keeps its answer for a minute',async()=>{
  let calls=0;
  const body={data:{limit:null,limit_remaining:null,usage:1.5}};
  const fetchStub=async()=>{calls++;return {ok:true,json:async()=>body};};
  const api=allowance.create({fetch:fetchStub,now:()=>1000});
  const first=await api.read({...OPENROUTER,key:'sk-or-test'});
  const second=await api.read({...OPENROUTER,key:'sk-or-test'});
  assert.equal(first.ok,true);
  assert.equal(first.balances[0].detail,'Spent 1.50 USD');
  assert.equal(second.balances[0].detail,'Spent 1.50 USD');
  assert.equal(calls,1,'the provider was read twice inside the cache window');
});

test('a missing or malformed key never reaches the provider',async()=>{
  let calls=0;
  const fetchStub=async()=>{calls++;return {ok:true,json:async()=>({})};};
  const api=allowance.create({fetch:fetchStub});
  const none=await api.read({...OPENROUTER,key:''});
  const broken=await api.read({...OPENROUTER,key:'sk-or-bad\nvalue'});
  assert.equal(none.ok,false);
  assert.match(none.note,/Connect an API key/);
  assert.equal(broken.ok,false);
  assert.equal(calls,0);
});
