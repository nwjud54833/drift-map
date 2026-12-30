# The Price of One Change

Open render.ipynb in Colab. Use each section in order and observe the two approval gates. All video decoding, Chrome and media work belong in Colab. No studio server is required. The default source is the launch-video branch. The upload option accepts the supplied source archive if that branch has not been pushed. Never put credentials in cells or source files.

The eight global frame ranges start at 0, 210, 390, 600, 780, 1200, 1440 and 1620. Each focus transition samples six frames on either side and clamps shot content to its range. Scene modules read the global frame, data.ts, local assets and pure motion functions. No autonomous timelines are mounted.

The score uses the original WAV. scripts/foley.py creates the effect files before the first browser launch. The check script enforces a prepared asset inventory in Colab. Only the 60-second audio composition is rendered with sound. Final loudness is measured again after AAC encoding.

Keep renders/manifest.json with the six chunks and the source revision. The notebook can copy to a mounted Drive folder. Restore that folder before resuming. A change to a scene or its imported components changes only the intersecting chunk hashes, including transition handles. Shared changes may invalidate more chunks. Sound uses a separate fingerprint. Review revised stills before approving a new source. To refresh only selected chunks after an external art review, keep the prior verified benchmark and update the approval through the notebook. Never accept stale chunks without the hash and decode tests.

The reference analyzer samples consecutive frames around six motion peaks and saves frame motion, sharpness and sound energy. Inspect the sheets, listen in Colab and use the evidence to refine the film. Only the reference MP4s belong in /content/driftmap_refs. They never ship with the production.
