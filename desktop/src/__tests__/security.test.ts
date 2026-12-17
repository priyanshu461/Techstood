import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import {
  isSafeAppNavigationUrl,
  isSafeExternalUrl,
  resolveSafeWebAssetPath,
} from '../security';

test('isSafeAppNavigationUrl restricts in-window navigation strictly to app://techstood', () => {
  assert.equal(isSafeAppNavigationUrl('app://techstood/'), true);
  assert.equal(isSafeAppNavigationUrl('app://techstood/studio'), true);
  assert.equal(isSafeAppNavigationUrl('https://evil.example.com'), false);
  assert.equal(isSafeAppNavigationUrl('file:///C:/Windows/win.ini'), false);
  assert.equal(isSafeAppNavigationUrl('javascript:alert(1)'), false);
});

test('isSafeExternalUrl allows only trusted HTTPS and mailto links', () => {
  assert.equal(isSafeExternalUrl('https://tijglddlmatjzlyiaaqa.supabase.co/storage/v1/object/sign/note.pdf'), true);
  assert.equal(isSafeExternalUrl('https://techstood.onrender.com/app-version.json'), true);
  assert.equal(isSafeExternalUrl('https://wa.me/919999999999'), true);
  assert.equal(isSafeExternalUrl('mailto:support@techstood.in'), true);
  assert.equal(isSafeExternalUrl('http://techstood.onrender.com'), false);
  assert.equal(isSafeExternalUrl('https://phishing.example.net/payload.exe'), false);
  assert.equal(isSafeExternalUrl('file:///C:/secret.txt'), false);
});

test('resolveSafeWebAssetPath blocks directory traversal outside web-dist', () => {
  const root = path.resolve('/app/web-dist');
  assert.equal(
    resolveSafeWebAssetPath(root, '/index.html'),
    path.join(root, 'index.html'),
  );
  assert.equal(
    resolveSafeWebAssetPath(root, '/../../Windows/System32/drivers/etc/hosts'),
    null,
  );
});
