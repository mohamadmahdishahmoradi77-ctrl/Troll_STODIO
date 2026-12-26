import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../admin.html',import.meta.url),'utf8');

test('dedicated admin editor exposes image upload only with images:upload permission',()=>{
 assert.match(html,/if\(can\('images:upload'\)\)\$\('#editorFields'\)\.insertAdjacentHTML\('beforeend','<div class="field full"><label for="editorImageFile">Upload image/);
 assert.match(html,/accept="image\/png,image\/jpeg,image\/webp,image\/gif"/);
});
test('admin editor uploads image to the protected API and saves returned URL with content',()=>{
 assert.match(html,/if\(!can\('images:upload'\)\)throw new Error\('Image upload permission required\.'\)/);
 assert.match(html,/form\.append\('image',imageFile\)/);
 assert.match(html,/api\('\/admin\/images\/upload',\{method:'POST',body:form\}\)/);
 assert.match(html,/body\.img=uploaded\.url\|\|uploaded\.webp_url/);
 assert.match(html,/imageFile\.size>5\*1024\*1024/);
});
