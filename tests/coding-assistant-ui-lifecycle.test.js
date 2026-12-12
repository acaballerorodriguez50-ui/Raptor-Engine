import test from 'node:test';
import assert from 'node:assert/strict';
import {bindQuestionInput} from '../coding-assistant-ui.js';

class FakeQuestionInput{
 constructor(){this.listeners=new Map()}
 addEventListener(type,listener){const rows=this.listeners.get(type)||new Set();rows.add(listener);this.listeners.set(type,rows)}
 removeEventListener(type,listener){this.listeners.get(type)?.delete(listener)}
 dispatch(type){for(const listener of this.listeners.get(type)||[])listener()}
 count(type){return this.listeners.get(type)?.size||0}
}

test('el listener de pregunta se retira al destruir el panel',()=>{
 const question=new FakeQuestionInput();let calls=0;
 const listener=()=>calls++;
 const dispose=bindQuestionInput(question,listener);
 assert.equal(question.count('input'),1);
 question.dispatch('input');assert.equal(calls,1);
 dispose();
 assert.equal(question.count('input'),0);
 question.dispatch('input');assert.equal(calls,1);
});

test('retirar dos veces el listener no produce efectos secundarios',()=>{
 const question=new FakeQuestionInput();let calls=0;
 const dispose=bindQuestionInput(question,()=>calls++);
 dispose();dispose();question.dispatch('input');
 assert.equal(question.count('input'),0);
 assert.equal(calls,0);
});

test('rechaza entradas que no pueden registrar y retirar listeners',()=>{
 assert.throws(()=>bindQuestionInput(null,()=>{}),/campo de pregunta/);
 assert.throws(()=>bindQuestionInput({addEventListener(){}},()=>{}),/campo de pregunta/);
 assert.throws(()=>bindQuestionInput(new FakeQuestionInput(),null),/campo de pregunta/);
});
