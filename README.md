# Palm UI Upload

Independent queue and validation for FileUpload, FileDropzone and ImageUpload. No Vue, React or DOM rendering dependencies. Import tokens and base styles before `@palmui/upload/styles.css`.

`createFileUploadQueue(options, events)` owns accepted files, stable IDs, immutable snapshots, waiting/active state, progress, concurrency, cancellation and retry. `add`, `remove`, `setFiles`, `enqueue`, `uploadAll`, `cancel`, `retry`, `configure` and `destroy` expose the lifecycle. The `upload(file,{signal,onProgress})` transport is supplied by the consumer. Cancellation releases a logical scheduler slot immediately and ignores stale completions; a transport must honor AbortSignal to stop actual network traffic. Observer exceptions are isolated and may be reported via `onObserverError`.

Controlled mode proposes changes through `onChange` without adopting files. The parent calls `setFiles` and optionally `enqueue(accepted)` after adoption for auto-upload. Uncontrolled `autoUpload` starts newly accepted files. External model replacements and initial files are never automatically sent. Disabled state pauses scheduling; active requests continue unless removed or destroyed. Changing concurrency affects subsequent scheduling, not already active requests.

`validateFiles` performs advisory MIME/extension, size, duplicate and count checks. The server must validate content and enforce authorization and upload limits. No transport, endpoint or credentials are assumed. The package is not yet published to npm.
