# Universe

A local-first universal toolkit application that consolidates everyday file, media, document, and digital utility workflows into a single desktop product owned outright by the user.

## Language

**Tool**:
A discrete user-facing capability in the catalog that transforms, inspects, generates, or fetches content.
_Avoid_: Feature, utility, converter, module

**Category**:
One of the top-level thematic groupings used to organize Tools in the catalog and spatial workspace.
_Avoid_: Section, group, folder, tab

**Artifact**:
Any concrete input or output handled by a Tool, including local files, media streams, images, documents, URLs, or text payloads.
_Avoid_: File, upload, media, item, payload

**Job**:
A tracked execution of a single Tool over one or more input Artifacts with explicit parameters, lifecycle state, and resulting output Artifacts.
_Avoid_: Task, run, process, action

**Batch**:
A grouped run of one compatible Tool across multiple input Artifacts with unified progress, cancellation, and grouped export.
_Avoid_: Bulk, queue, multi-file run

**Handoff**:
The immediate transfer of a completed Job's output Artifact as the input to another compatible Tool without manually exporting and re-importing it.
_Avoid_: Pipeline, chain, workflow, redirect

**Engine**:
A local processing runtime or AI model package required by one or more Tools, either bundled with the application or acquired on demand from upstream open-source releases.
_Avoid_: Binary, dependency, plugin, backend, worker

**Spatial Stage**:
The interactive 3D orbital environment presenting the central omni-drop orb and Category nodes as the primary navigation surface.
_Avoid_: Home page, 3D scene, canvas, dashboard

**Workbench**:
The focused translucent workspace surface where a user previews an Artifact, adjusts Tool parameters, runs a Job, and triggers Handoffs.
_Avoid_: Page, modal, screen, form

**License Key**:
An optional cryptographically signed offline token that unlocks a commercial build permanently without contacting any remote server.
_Avoid_: Serial, activation, DRM, subscription

