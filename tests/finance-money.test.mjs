import test from 'node:test';
import assert from 'node:assert/strict';
import {parseGhs,formatGhs} from '../finance-money.js';
test('GHS amounts use exact integer pesewas',()=>{
  assert.equal(parseGhs('0.01'),1n);
  assert.equal(parseGhs('0.10')+parseGhs('0.20'),30n);
  assert.equal(formatGhs(30n),'0.30');
  assert.equal(formatGhs(-1n),'-0.01');
  assert.equal(parseGhs('9999999999.99'),999999999999n);
});
test('invalid, zero and ambiguous amounts are rejected',()=>{
  for(const value of ['0','0.00','-1','1.001','1e3','1,000',' 1','01','10000000000',1,null]) assert.throws(()=>parseGhs(value));
  assert.throws(()=>formatGhs(1));
});
