import { test, expect } from './coverage-fixture.mjs';
import {nativeBlurCount} from './native-blur.mjs';
test.beforeEach(async ({ page }) => {
    await page.goto('/tests/browser/fixture.html');
    await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
});
test("focused row retains same action across external reorder", async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { mountFileUpload } = window.api;
        const host = document.body.appendChild(document.createElement('div'));
        const a = new File(['a'], 'a.txt'), b = new File(['b'], 'b.txt');
        const binding = mountFileUpload(host, { files: [a, b], multiple: true });
        try {
            const button = host.querySelector('button[aria-label="Удалить файл b.txt"]');
            button.focus();
            const before = document.activeElement === button;
            binding.setFiles([b, a]);
            return { before, retained: document.activeElement === button, order: Array.from(host.querySelectorAll('[data-upload-id]')).map(x => x.querySelector('.palm-ui-file-upload__filename').textContent), sameNode: host.querySelector('button[aria-label="Удалить файл b.txt"]') === button };
        }
        finally {
            binding.destroy();
        }
    });
    expect(result).toEqual({ "before": true, "retained": true, "order": ["b.txt", "a.txt"], "sameNode": true });
});
test("focus moved outside a shadow tree during removal is not stolen", async ({ page }) => {
    const nativeBlur = await nativeBlurCount(page, 'remove', true);
    const result = await page.evaluate(async () => {
        const { mountFileUpload } = window.api;
        const outer = document.body.appendChild(document.createElement('div')), outside = document.createElement('button');
        outside.textContent = 'Other control';
        document.body.append(outside);
        const host = document.createElement('div');
        outer.attachShadow({ mode: 'open' }).append(host);
        const a = new File(['a'], 'a.txt'), b = new File(['b'], 'b.txt');
        const binding = mountFileUpload(host, { files: [a, b], multiple: true });
        try {
            const button = host.querySelector('button[aria-label="Удалить файл a.txt"]');
            button.focus();
            const before = outer.shadowRoot.activeElement === button;
            let blurred = 0;
            button.addEventListener('blur', () => { blurred++; outside.focus(); }, { once: true });
            binding.remove(binding.getSnapshot().items[0].id);
            return { before, blurred, outside: document.activeElement === outside, fallback: outer.shadowRoot.activeElement?.getAttribute('aria-label') ?? null, remaining: binding.getSnapshot().items.map(i => i.file.name) };
        }
        finally {
            binding.destroy();
            outside.remove();
        }
    });
    expect(result).toEqual({ before: true, blurred: nativeBlur, outside: nativeBlur === 1, fallback: nativeBlur ? null : "Удалить файл b.txt", remaining: ["b.txt"] });
});
test("focused action removed falls back to remaining row then picker", async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { mountFileUpload } = window.api;
        const host = document.body.appendChild(document.createElement('div'));
        const a = new File(['a'], 'a.txt'), b = new File(['b'], 'b.txt');
        const binding = mountFileUpload(host, { files: [a, b], multiple: true });
        try {
            const button = host.querySelector('button[aria-label="Удалить файл a.txt"]');
            button.focus();
            binding.remove(binding.getSnapshot().items[0].id);
            const next = document.activeElement?.getAttribute('aria-label');
            binding.remove(binding.getSnapshot().items[0].id);
            return { next, picker: document.activeElement === host.querySelector('[data-upload-picker]'), remaining: binding.getSnapshot().items.length };
        }
        finally {
            binding.destroy();
        }
    });
    expect(result).toEqual({ "next": "Удалить файл b.txt", "picker": true, "remaining": 0 });
});
test("reorder does not steal focus from another upload instance", async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { mountFileUpload } = window.api;
        const host = document.body.appendChild(document.createElement('div')), other = document.createElement('div');
        document.body.append(other);
        const a = new File(['a'], 'a.txt'), b = new File(['b'], 'b.txt'), c = new File(['c'], 'c.txt');
        const binding = mountFileUpload(host, { files: [a, b], multiple: true }), second = mountFileUpload(other, { files: [c] });
        try {
            const button = other.querySelector('button[data-action="remove"]');
            button.focus();
            binding.setFiles([b, a]);
            return { retained: document.activeElement === button, order: binding.getSnapshot().items.map(i => i.file.name) };
        }
        finally {
            binding.destroy();
            second.destroy();
            other.remove();
        }
    });
    expect(result).toEqual({ "retained": true, "order": ["b.txt", "a.txt"] });
});
test("shadow-root fallback returns to an available local action when no new focus exists", async ({ page }) => {
    const result = await page.evaluate(async () => {
        const { mountFileUpload } = window.api;
        const outer = document.body.appendChild(document.createElement('div')), host = document.createElement('div');
        const shadow = outer.attachShadow({ mode: 'open' });
        shadow.append(host);
        const a = new File(['a'], 'a.txt'), b = new File(['b'], 'b.txt');
        const binding = mountFileUpload(host, { files: [a, b], multiple: true });
        try {
            const button = host.querySelector('button[aria-label="Удалить файл a.txt"]');
            button.focus();
            binding.remove(binding.getSnapshot().items[0].id);
            const next = shadow.activeElement?.getAttribute('aria-label');
            binding.remove(binding.getSnapshot().items[0].id);
            return { next, picker: shadow.activeElement === host.querySelector('[data-upload-picker]'), remaining: binding.getSnapshot().items.length };
        }
        finally {
            binding.destroy();
        }
    });
    expect(result).toEqual({ "next": "Удалить файл b.txt", "picker": true, "remaining": 0 });
});
