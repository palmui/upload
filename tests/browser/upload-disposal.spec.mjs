import { test, expect } from './coverage-fixture.mjs';
import {nativeBlurCount} from './native-blur.mjs';
test.beforeEach(async ({ page }) => {
    await page.goto('/tests/browser/fixture.html');
    await expect(page.locator('body')).toHaveAttribute('data-ready', 'true');
});
test("destroy during focused image row removal must not create new previews after teardown", async ({ page }) => {
    const nativeBlur = await nativeBlurCount(page, 'remove');
    const result = await page.evaluate(async (nativeBlur) => {
        const { mountImageUpload } = window.api, host = document.body.appendChild(document.createElement('div')), create = URL.createObjectURL, revoke = URL.revokeObjectURL, created = [], revoked = [];
        URL.createObjectURL = function (file) { const url = create.call(URL, file); created.push([file.name, url]); return url; };
        URL.revokeObjectURL = function (url) { revoked.push(url); revoke.call(URL, url); };
        const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFklEQVR4nGP8IJnyn4GBgYGJAQrgDAA7hgJy550NMQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
        const a = new File([bytes], 'a.png', { type: 'image/png' }), b = new File([bytes], 'b.png', { type: 'image/png' }), keep = document.createElement('span');
        host.append(keep);
        const errors = [];
        const binding = mountImageUpload(host, { files: [a, b], autoUpload: false, onObserverError: e => errors.push({ message: String(e), errors: e.errors?.map(x => ({ message: String(x), errors: x.errors?.map(String) })) }) });
        try {
            await Promise.all([...host.querySelectorAll('img')].map(img => img.decode()));
            const ownedRoot = host.querySelector('.palm-ui-file-upload');
            const btn = host.querySelector('button[aria-label="Удалить файл a.png"]');
            btn.focus();
            const focused = document.activeElement === btn;
            let blurred = 0;
            const onBlur = () => { blurred++; binding.destroy(); };
            btn.addEventListener('blur', onBlur, { once: true });
            binding.remove(binding.getSnapshot().items[0].id);
            await Promise.resolve();
            const intermediate = { rows: [...host.querySelectorAll('img')].map(img => img.alt), revoked: created.map(x => revoked.filter(url => url === x[1]).length), root: ownedRoot.isConnected, focus: document.activeElement?.getAttribute('aria-label') ?? null };
            // No native blur means no destroy callback ran. Inspect that live state
            // before explicitly exercising ordinary teardown and remount.
            if (nativeBlur === 0) { btn.removeEventListener('blur', onBlur); binding.destroy(); }
            const result = { focused, intermediate, blurred, created: created.map(x => x[0]), revoked: created.map((x) => revoked.filter(url => url === x[1]).length), errors, detachedRows: ownedRoot.querySelectorAll('[data-upload-id]').length, ownedRoot: host.querySelectorAll('.palm-ui-file-upload').length, kept: host.contains(keep) };
            const next = mountImageUpload(host, { autoUpload: false });
            next.destroy();
            return result;
        }
        finally {
            binding.destroy();
            for (const [, url] of created)
                if (!revoked.includes(url))
                    revoke.call(URL, url);
            URL.createObjectURL = create;
            URL.revokeObjectURL = revoke;
        }
    }, nativeBlur);
    expect(result).toEqual({ focused: true, intermediate: nativeBlur ? {rows: [], revoked: [1, 1], root: false, focus: null} : {rows: ["b.png"], revoked: [1, 0], root: true, focus: "Удалить файл b.png"}, "blurred": nativeBlur, "created": ["a.png", "b.png"], "revoked": [1, 1], "ownedRoot": 0, "kept": true, "errors": [], "detachedRows": 0 });
});
test("destroy during focused image row reorder must not create previews or report errors", async ({ page }) => {
    const nativeBlur = await nativeBlurCount(page, 'move');
    const result = await page.evaluate(async (nativeBlur) => {
        const { mountImageUpload } = window.api, host = document.body.appendChild(document.createElement('div')), create = URL.createObjectURL, revoke = URL.revokeObjectURL, created = [], revoked = [];
        URL.createObjectURL = function (file) { const url = create.call(URL, file); created.push([file.name, url]); return url; };
        URL.revokeObjectURL = function (url) { revoked.push(url); revoke.call(URL, url); };
        const bytes = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAYAAAC56t6BAAAAFklEQVR4nGP8IJnyn4GBgYGJAQrgDAA7hgJy550NMQAAAABJRU5ErkJggg=='), c => c.charCodeAt(0));
        const a = new File([bytes], 'a.png', { type: 'image/png' }), b = new File([bytes], 'b.png', { type: 'image/png' }), keep = document.createElement('span');
        host.append(keep);
        const errors = [];
        const binding = mountImageUpload(host, { files: [a, b], autoUpload: false, onObserverError: e => errors.push({ message: String(e), errors: e.errors?.map(x => ({ message: String(x), errors: x.errors?.map(String) })) }) });
        try {
            await Promise.all([...host.querySelectorAll('img')].map(img => img.decode()));
            const ownedRoot = host.querySelector('.palm-ui-file-upload');
            const btn = host.querySelector('button[aria-label="Удалить файл b.png"]');
            btn.focus();
            const focused = document.activeElement === btn;
            let blurred = 0;
            const onBlur = () => { blurred++; binding.destroy(); };
            btn.addEventListener('blur', onBlur, { once: true });
            binding.setFiles([b, a]);
            await Promise.resolve();
            const intermediate = { rows: [...host.querySelectorAll('img')].map(img => img.alt), revoked: created.map(x => revoked.filter(url => url === x[1]).length), root: ownedRoot.isConnected, focus: document.activeElement?.getAttribute('aria-label') ?? null };
            // No native blur means no destroy callback ran. Inspect that live state
            // before explicitly exercising ordinary teardown and remount.
            if (nativeBlur === 0) { btn.removeEventListener('blur', onBlur); binding.destroy(); }
            const result = { focused, intermediate, blurred, created: created.map(x => x[0]), revoked: created.map((x) => revoked.filter(url => url === x[1]).length), errors, detachedRows: ownedRoot.querySelectorAll('[data-upload-id]').length, ownedRoot: host.querySelectorAll('.palm-ui-file-upload').length, kept: host.contains(keep) };
            const next = mountImageUpload(host, { autoUpload: false });
            next.destroy();
            return result;
        }
        finally {
            binding.destroy();
            for (const [, url] of created)
                if (!revoked.includes(url))
                    revoke.call(URL, url);
            URL.createObjectURL = create;
            URL.revokeObjectURL = revoke;
        }
    }, nativeBlur);
    expect(result).toEqual({ focused: true, intermediate: nativeBlur ? {rows: [], revoked: [1, 1], root: false, focus: null} : {rows: ["b.png", "a.png"], revoked: [0, 0], root: true, focus: "Удалить файл b.png"}, "blurred": nativeBlur, "created": ["a.png", "b.png"], "revoked": [1, 1], "ownedRoot": 0, "kept": true, "errors": [], "detachedRows": 0 });
});
test("destroy aborts active transports and stale settlements do not reach remounted binding", async ({ page }) => {
    const result = await page.evaluate(async () => { const { mountFileUpload } = window.api; const host = document.body.appendChild(document.createElement('div')), kept = document.createElement('span'); host.append(kept); const calls = [], events = []; const a = new File(['a'], 'a.txt'), b = new File(['b'], 'b.txt'); const upload = (file, ctx) => new Promise((resolve, reject) => calls.push({ file, ctx, resolve, reject })); const first = mountFileUpload(host, { files: [a, b], multiple: true, upload, concurrency: 1, onSuccess: (f, r) => events.push([f.name, r]), onError: (f, e) => events.push([f.name, String(e)]) }); first.uploadAll(); const oldInput = first.input; const oldButton = host.querySelector('[data-upload-picker]'); first.destroy(); first.destroy(); const afterDestroy = { aborted: calls[0].ctx.signal.aborted, oldConnected: oldInput.isConnected, oldButtonConnected: oldButton.isConnected, kept: host.contains(kept) }; const second = mountFileUpload(host, { files: [b], upload, onSuccess: (f, r) => events.push([f.name, r]) }); try {
        second.uploadAll();
        const before = second.getSnapshot();
        calls[0].ctx.onProgress(60);
        calls[0].resolve('stale');
        await new Promise(resolve => setTimeout(resolve, 0));
        const stable = before === second.getSnapshot();
        calls[1].resolve('fresh');
        await new Promise(resolve => setTimeout(resolve, 0));
        return { ...afterDestroy, stable, started: calls.map(c => c.file.name), events, status: second.getSnapshot().items[0].status };
    }
    finally {
        second.destroy();
    } });
    expect(result).toEqual({ "aborted": true, "oldConnected": false, "oldButtonConnected": false, "kept": true, "stable": true, "started": ["a.txt", "b.txt"], "events": [["b.txt", "fresh"]], "status": "uploaded" });
});
