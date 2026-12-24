import assert from 'node:assert/strict';
import {test} from 'node:test';
import {publicMailOrigin} from '../public-mail-origin.js';
import {academyMailLink} from '../academy-mail.js';

test('production and unset environments accept only official HTTPS origins',()=>{
  for(const mode of ['production',undefined]){
    for(const host of ['prayerarmyinternational.com','www.prayerarmyinternational.com']){
      const env={NODE_ENV:mode,PAI_PUBLIC_BASE_URL:'https://'+host};
      assert.equal(publicMailOrigin(env).origin,'https://'+host);
      assert.equal(academyMailLink('/academy/activate',{token:'a'.repeat(64)},env).origin,'https://'+host);
    }
    for(const u of ['http://prayerarmyinternational.com','https://localhost:8080','https://127.0.0.1:8080','https://10.0.0.1','https://[::1]','https://prayerarmyinternational.com.evil.test','https://prayerarmyinternational.com:8080','https://user@prayerarmyinternational.com','https://prayerarmyinternational.com/path']){
      assert.throws(()=>publicMailOrigin({NODE_ENV:mode,PAI_PUBLIC_BASE_URL:u}),u);
    }
  }
});
test('explicit staging uses configured HTTPS public origin, loopback is fixture-only',()=>{
  assert.equal(publicMailOrigin({NODE_ENV:'staging',PAI_PUBLIC_BASE_URL:'https://staging.example.org'}).origin,'https://staging.example.org');
  for(const mode of ['development','staging']){
    assert.throws(()=>publicMailOrigin({NODE_ENV:mode,PAI_PUBLIC_BASE_URL:'https://localhost:8080'}));
    assert.throws(()=>publicMailOrigin({NODE_ENV:mode,PAI_PUBLIC_BASE_URL:'https://172.16.10.5'}));
  }
  assert.equal(publicMailOrigin({NODE_ENV:'test',PAI_PUBLIC_BASE_URL:'https://127.0.0.1:8080'}).port,'8080');
});
