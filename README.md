# Palm UI Upload

Independent queue and validation for FileUpload, FileDropzone and ImageUpload. No Vue, React or DOM rendering dependencies. Import tokens and base styles before `@palmui/upload/styles.css`.

`createFileUploadQueue(options, events)` owns accepted files, stable IDs, immutable snapshots, waiting/active state, progress, concurrency, cancellation and retry. `add`, `remove`, `setFiles`, `enqueue`, `uploadAll`, `cancel`, `retry`, `configure` and `destroy` expose the lifecycle. The `upload(file,{signal,onProgress})` transport is supplied by the consumer. Cancellation releases a logical scheduler slot immediately and ignores stale completions; a transport must honor AbortSignal to stop actual network traffic. Observer exceptions are isolated and may be reported via `onObserverError`.

Controlled mode proposes changes through `onChange` without adopting files. The parent calls `setFiles` and optionally `enqueue(accepted)` after adoption for auto-upload. Uncontrolled `autoUpload` starts newly accepted files. External model replacements and initial files are never automatically sent. Disabled state pauses scheduling; active requests continue unless removed or destroyed. Changing concurrency affects subsequent scheduling, not already active requests.

`validateFiles` performs advisory MIME/extension, size, duplicate and count checks. The server must validate content and enforce authorization and upload limits. No transport, endpoint or credentials are assumed. The package is not yet published to npm.

## Native DOM adapters

`mountFileUpload(host, options)`, `mountFileDropzone(host, options)` and `mountImageUpload(host, options)` mount into a connected host and preserve caller-owned children. They reuse the queue, expose its snapshot and commands, and provide `pick()`, `focus()`, `update(partialOptions)` and `destroy()`. Field mode defaults to single/manual selection; dropzone and images default to multiple/auto-upload. Image mode rejects non-images and owns local object URLs, releasing them on decode error, removal and teardown. No remote URLs or HTML are interpreted from file names. The file input is deliberately unnamed: the supplied transport owns submission, not native form serialization. Controlled models propose file changes; commit with `setFiles()` and `enqueue()` if auto-upload is desired. Initial/external values are trusted selections, not automatically uploaded. Import tokens, shared base styles and upload CSS. Native renderers use the same structure and tokens; Vue scoped slots remain adapter-specific. Size formatting retains the existing binary divisor with localized byte/kilobyte/megabyte labels.

`configure({files, ...options})` adopts new files and configuration atomically before scheduling; the DOM `update()` uses this contract. The pure `createFileSizeFormatter(locale)` helper is shared by renderers.
