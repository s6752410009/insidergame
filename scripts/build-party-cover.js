#!/usr/bin/env node
/** วาดภาพปกเกม "ใครน่าจะ…" เอง (HTML → JPG ผ่าน Chromium) ใช้รูป 3D Fluent Emoji (MIT) ที่มีในเว็บอยู่แล้ว */
const path = require('node:path');
const { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..');
const fs = require('node:fs');
const art = code => 'data:image/webp;base64,' + fs.readFileSync(path.join(ROOT, 'public/assets/avatars', code + '.webp')).toString('base64');
(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1024, height: 576 } });
    const faces = ['1f60e', '1f921', '1f929', '1f47d', '1f981', '1f984'];
    await page.setContent(`<html><body style="margin:0;width:1024px;height:576px;overflow:hidden;background:radial-gradient(circle at 70% 30%,#3a1420,#121418 70%);font-family:sans-serif;position:relative">
      ${faces.map((f, i) => { const a = (i / faces.length) * Math.PI * 2; const x = 512 + Math.cos(a) * 330 - 70, y = 288 + Math.sin(a) * 190 - 70; return `<img src="${art(f)}" style="position:absolute;left:${x}px;top:${y}px;width:140px;height:140px;filter:drop-shadow(0 10px 18px rgba(0,0,0,.5))">`; }).join('')}
      <div style="position:absolute;left:50%;top:50%;width:250px;height:250px;margin:-125px 0 0 -125px;border-radius:50%;background:#ef5350;box-shadow:0 0 0 14px rgba(239,83,80,.25),0 20px 50px rgba(0,0,0,.5);display:grid;place-items:center">
        <img src="${art('1f0cf')}" style="width:150px;height:150px;transform:rotate(-8deg)">
      </div></body></html>`);
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(ROOT, 'public/assets/games/party/cover.jpg'), type: 'jpeg', quality: 82 });
    await browser.close();
    console.log('cover written');
})();
