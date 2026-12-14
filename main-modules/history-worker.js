'use strict';
const {parentPort}=require('node:worker_threads');
const {model}=require('../renderer/shared/history-core');
const {createHash}=require('node:crypto');
const indexes=new Map();let bytes=0,built=0,reused=0;
parentPort.on('message',({id,payload})=>{try{
  const {options,...snapshot}=payload,source=JSON.stringify(snapshot),key=createHash('sha256').update(source).digest('hex');let indexed=indexes.get(key);
  if(indexed){reused++;indexes.delete(key);indexes.set(key,indexed);}else{
    built++;for(const entries of Object.values(snapshot.entries))for(const entry of entries)Object.defineProperty(entry,'_searchText',{value:(entry.name+' '+entry.title+' '+entry.url).toLowerCase()});
    indexed={snapshot,bytes:Buffer.byteLength(source)*2};if(indexed.bytes<=32*1024*1024){indexes.set(key,indexed);bytes+=indexed.bytes;while(indexes.size>4||bytes>32*1024*1024){const oldest=indexes.keys().next().value;bytes-=indexes.get(oldest).bytes;indexes.delete(oldest);}}
  }
  parentPort.postMessage({id,model:model(indexed.snapshot,options),index:{built,reused,bytes}});
}catch(error){parentPort.postMessage({id,error:String(error.message||error)});}});
