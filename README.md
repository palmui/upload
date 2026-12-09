# Palm UI Upload

FileUpload, FileDropzone and ImageUpload with validation, progress, concurrency, retry and cancellation. The application supplies the upload transport; the library does not choose an endpoint.

## Setup

Source-package documentation for 0.1.0; registry availability is not assumed. Obtain compatible source-built archives of core, tokens, styles, upload; the [gallery bootstrap](https://github.com/palmui/palmui.github.io/blob/main/scripts/bootstrap.mjs) records the pinned dependency set and packaging order. Install the matching archives in the consumer application. For styled DOM controls, import:

```ts
import '@palmui/tokens/palm.css';
import '@palmui/styles/index.css';
import '@palmui/upload/styles.css';
```

## Usage

Given a connected `<div id="files"></div>`, mount a file field. The transport below simulates success locally; replace it with your authenticated upload implementation for real transfers.

```ts
import { mountFileUpload } from '@palmui/upload';

const binding = mountFileUpload(document.querySelector<HTMLElement>('#files')!, {
  label: 'Attachments', multiple: true, maxFiles: 3,
  accept: 'image/*', autoUpload: false,
  upload: async (file, { signal, onProgress }) => {
    signal.throwIfAborted();
    onProgress(100);
    return { name: file.name };
  },
  onSuccess: (file, response) => console.log(file.name, response),
});
// On teardown: binding.destroy();
```

## API overview

`createFileUploadQueue(options, events)` owns accepted files, stable IDs, immutable snapshots, waiting/active state, progress, concurrency, cancellation and retry. `add`, `remove`, `setFiles`, `enqueue`, `uploadAll`, `cancel`, `retry`, `configure` and `destroy` expose the lifecycle. The `upload(file,{signal,onProgress})` transport is supplied by the consumer. Cancellation releases a logical scheduler slot immediately and ignores stale completions; a transport must honor AbortSignal to stop actual network traffic. Observer exceptions are isolated and may be reported via `onObserverError`.

Controlled mode proposes changes through `onChange` without adopting files. The parent calls `setFiles` and optionally `enqueue(accepted)` after adoption for auto-upload. Uncontrolled `autoUpload` starts newly accepted files. External model replacements and initial files are never automatically sent. If synchronous validation or event callbacks supersede a selection by changing the model or selection policy, obsolete additions, proposals and automatic uploads are discarded. The result of `add()` still describes the validation performed against its original input snapshot. Disabled state pauses scheduling; active requests continue unless removed or destroyed. Changing concurrency affects subsequent scheduling, not already active requests.

`validateFiles` performs advisory MIME/extension, size, duplicate and count checks. The server must validate content and enforce authorization and upload limits. No transport, endpoint or credentials are assumed. 

## Native DOM adapters

`mountFileUpload(host, options)`, `mountFileDropzone(host, options)` and `mountImageUpload(host, options)` mount into a connected host and preserve caller-owned children. They reuse the queue, expose its snapshot and commands, and provide `pick()`, `focus()`, `update(partialOptions)` and `destroy()`. Field mode defaults to single/manual selection; dropzone and images default to multiple/auto-upload. Image mode rejects non-images and owns local object URLs, releasing them on decode error, removal and teardown. No remote URLs or HTML are interpreted from file names. The file input is deliberately unnamed: the supplied transport owns submission, not native form serialization. Controlled models propose file changes; commit with `setFiles()` and `enqueue()` if auto-upload is desired. Initial/external values are trusted selections, not automatically uploaded. Import tokens, shared base styles and upload CSS. Native renderers use the same structure and tokens; Vue scoped slots remain adapter-specific. Size formatting retains the existing binary divisor with localized byte/kilobyte/megabyte labels.

`configure({files, ...options})` adopts new files and configuration atomically before scheduling; the DOM `update()` uses this contract. `createFileSizeFormatter(locale)` formats file sizes. `fileLimit`, `imageAccept`, `isImage`, `fileUploadLabels` and `fileLabel` support custom renderers. Queue options accept `accept`, `multiple`, `maxFiles`, `maxFileSize`, `allow`, `files`, `controlled`, `upload`, `autoUpload`, `concurrency` and `disabled`. Snapshot items include id, file, status and nullable percentage progress. The status is queued, uploading, uploaded, error or cancelled; rejections use type, size, limit or duplicate. Callbacks include `onChange`, `onReject`, `onSuccess`, `onError` and `onObserverError`.

## Component guides

[file upload](https://github.com/palmui/palmui.github.io/blob/main/docs/components/file-upload.md). [Vue adapter](https://github.com/palmui/vue/tree/main/packages/upload). The gallery uses pinned dependencies; its examples are not a complete reference for every source revision.

MIT — [license](LICENSE) · [Third-party notices](THIRD_PARTY_NOTICES.md).
