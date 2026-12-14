'use strict';
const {parentPort,workerData}=require('node:worker_threads');
try{const {align}=require('../renderer/shared/audio-alignment');parentPort.postMessage(align(new Float32Array(workerData.a),new Float32Array(workerData.b),workerData.options));}catch(error){parentPort.postMessage({ok:false,reason:error.message});}
