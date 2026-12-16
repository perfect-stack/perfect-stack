# Perfect-Stack Architecture

> **Living Documentation**: This document is the primary architectural map for the Perfect-Stack platform. It is designed to be easily read and reviewed by humans, as well as serve as an immediate architectural kickstart for AI assistants.
> 
> *Companion Reading*: For developer onboarding, core concepts, and practical feature implementation techniques, see [**`Development Guide.md`**](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/docs/Development%20Guide.md).
>
> *Rule*: If any architectural patterns, core abstractions, or directory conventions change, this document must be updated accordingly.

---

## 1. Executive Summary & Core Philosophy

**Perfect-Stack** is a metadata-driven low-code platform and enterprise application stack built on **Angular**, **NestJS**, **Knex/PostgreSQL**, and **Docker**.

### The Core Concept
Instead of hand-coding boilerplate CRUD endpoints, database tables, forms, validation rules, and search pages for every business domain, Perfect-Stack allows you to declare **Metadata** (JSON models). From this declarative metadata, the platform automatically:
1. **Generates & Manages Database Schemas**: Dynamically creates tables, foreign keys, timestamps, and indexes.
2. **Exposes Universal REST & Query APIs**: Provides generic CRUD ([`DataService`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/data/data.service.ts)) and query capabilities ([`QueryService`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/data/query.service.ts)) that interpret entity definitions at runtime.
3. **Renders Dynamic Angular UIs**: Generates rich search screens, view/edit forms, typeaheads, child entity tables, and relationship pickers dynamically via [`ngx-perfect-stack`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack).

---

## 2. Glossary & Mental Model

When discussing or working with Perfect-Stack, certain terms are frequently used to mean either a **declarative JSON definition** on disk or the **runtime object/page** in action. Understanding this distinction prevents ambiguity:

| Term | Context 1: The "JSON" Definition (Disk/Schema) | Context 2: The Runtime Representation |
| :--- | :--- | :--- |
| **Meta Entity** | The JSON definition file located in `meta/entities/<EntityName>.json` (e.g. [`Pet.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities/Pet.json)), specifying attributes, types, rules, relationships, and schema options. | The in-memory schema object (`MetaEntity` TypeScript class/interface) or the underlying database table and ORM structure generated from that schema. |
| **Meta Page** | The JSON layout definition located in `meta/page/<EntityName>.<pageType>.json` (e.g. [`Pet.search.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/page/Pet.search.json) or [`Pet.view_edit.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/page/Pet.view_edit.json)), defining grid cells, templates, and UI components. | The active Angular view rendered in the browser (e.g., the search page or edit dialog currently being used by the user). |
| **Meta Attribute** | The attribute object in an entity's JSON (name, label, type, visibility, rules, comparisonField, relationshipTarget). | The runtime property on the entity model and corresponding column in the database table. |
| **Meta Menu** | The navigation JSON file in `meta/menu/*.json` defining sidebar and header menus. | The rendered navigation bar component in the Angular client. |
| **Meta Role** | The authorization JSON file in `meta/role/*.json` declaring permissions and entity/page access rules. | The runtime security context evaluating whether the active user can view/edit specific records or pages. |
| **Template & Cell** | The layout structures inside a Meta Page JSON specifying grid layout (width, height, component type). | The rendered layout container (form, table, tab) and UI input widget (Text, Select, Date, Checkbox, etc.) on screen. |
| **Data vs. Metadata** | **Metadata** describes the structure, types, rules, and layout of the application (`meta/`). | **Data** represents the actual business records (e.g. a specific Pet named "Fido") stored in the database and fetched via `DataService`. |

> [!NOTE]
> In conversation or issues, references like *"check the Pet Meta Entity"* or *"update the Pet Meta Page"* may mean either editing the JSON file in `meta/` or debugging the runtime component/service that consumes it. Pay attention to whether the problem is declarative (schema/layout) or programmatic (runtime/renderer).

---

## 3. Monorepo Directory Layout

The repository is structured as a multi-package monorepo without a single root `package.json`. Each subproject manages its own dependencies and configuration:

```text
perfect-stack/
├── docs/
│   ├── Architecture.md                 # This architectural reference guide
│   └── Development Guide.md            # Developer onboarding guide & practical techniques
├── README.md                         # Project overview and roadmap
│
├── .agents/skills/
│   └── AGENTS.md                     # Engineering standards, architecture rules & agent directives
│
├── angular-workspace/                # Angular monorepo
│   └── projects/
│       ├── ngx-perfect-stack/        # Core Angular UI library (published package)
│       └── vet-clinic-client/        # Symlink to testing/vet-clinic/client demo app
│
├── nestjs-server/                    # NestJS backend library and utilities
│   ├── libs/
│   │   └── nestjs-server/src/        # Core backend service library (@perfect-stack/nestjs-server)
│   └── media/                        # Local media/file storage folders
│
├── nestjs-client/                    # Generated/client SDK for NestJS APIs
│
└── testing/                          # Dedicated testing subprojects
    ├── test-server/                  # Fast BDD integration tests for backend services
    └── vet-clinic/                   # Full-stack reference implementation & E2E suite
        ├── client/                   # Angular frontend application
        ├── server/                   # NestJS backend application
        └── meta/                     # Canonical metadata definitions (entities, pages, menu, roles)
```

---

## 4. Key Subsystems & Core Locations

### 4.1. Core Frontend Library: [`ngx-perfect-stack`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib)
Located at [`angular-workspace/projects/ngx-perfect-stack/src/lib`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib):
- **[`data/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib/data)**:
  - `data-search/`: Dynamic search pages, criteria filters, sorting, and result tables.
  - `data-edit/`: Dynamic create/edit forms with automatic validation, dirty checking, and save handlers. `DataEditComponent.onSave` awaits `EventService.dispatchOnBeforeSave` (`PageListener.onBeforeSave` returning `void | boolean | Promise<boolean> | Observable<boolean>`), aborting save cleanly if a listener returns `false`.
  - `data-service/`: Angular HTTP client communicating with backend `DataService` and `QueryService`.
  - `controller/layout/cell/`: `CellComponent` supports application-provided custom cell components via the `CUSTOM_CELL_COMPONENTS` multi-provider `InjectionToken`, rendering matching `cell.component` names dynamically through `*ngComponentOutlet` with `{ mode, cell, formGroup, ctx, idSuffix }` inputs.
  - `controller/layout/tool-view/page-title-tool/`: `PageTitleToolComponent` displays a `"New <entityNameSingular>"` fallback title when evaluating an empty title expression on unsaved entities.
  - `controller/layout/controls/geometry-control/`: `GeometryControlComponent` + `gpx-geojson.utils.ts` supporting GeoJSON editing, `.geojson`/`.json`/`.gpx` file drop/upload, GPX paste interception (preferring tracks/routes via Choice 1 with `DOMParser`, 2D WGS84 normalization, `FeatureCollection` extraction, and Douglas-Peucker line simplification above 250 vertices), forced map pan/zoom on import via `MapEditCoordinatorService.panToTarget(..., true)`, and sibling `centerpoint` auto-sync (including `MultiPoint` centroid).
  - `controller/layout/tool-view/map-tool/`: ArcGIS `MapToolComponent`, `MapEditCoordinatorService` (including `MapPanRequest` with `force` zoom/pan and deferred readiness handling), and `MapPreferencesService` (versioned, extendable `localStorage` persistence for map size mode excluding `fullscreen`, basemap, and reference layer visibility toggles, plus `MapReferenceLayer` `opacity`/`renderer` overrides, and rendering for `Point`, `MultiPoint`, `LineString`, `MultiLineString`, `Polygon`, and `MultiPolygon`).
  - `controller/layout/controls/media-gallery-control/`: `MediaGalleryControlComponent` (`MediaGallery`) supporting `4×1` default with interactive `4×1`/`4×2`/`4×3` row switcher, `hideWhenEmpty` (hides view sections/rows cleanly; collapses to compact `Add Media` button in edit mode), `accept` MIME filtering (defaulting to `'image/*'`), TinyMCE `Html` comment editing modal + sanitized hover popover, click-to-enlarge full-size lightbox, and custom `cardFooterComponent`. `DefaultMediaDataProvider` resolves both `s3_arn` and legacy `path`, and skips auth Bearer injection (`withDIY()`) for presigned S3 URLs. (`MediaControlComponent` / `Media` is `@deprecated`.)
- **[`template/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib/template)**:
  - Layout rendering engine: Interprets templates, cell coordinates, and widget component bindings across header, form, table, card, and formList (card-based form lists for child collections).
  - Property sheets, attribute palettes, and template controllers.
  - **Interactive Unit-of-Measure (UoM) Scaling**: In edit mode for `Double` attributes with supported SI units (`g`/`kg`/`t`, `mm`/`m`/`km`, `cm2`/`m2`/`ha`/`km2`), `TextFieldControlComponent` (and `AssertionControlComponent` driving it across `Card`, `Field`, and `Table` layouts) turns the Bootstrap input-group suffix into a clickable unit toggle using `utils/unit-of-measure.ts`, highlighting scaled inputs in light blue (`bg-info-subtle`) while keeping the underlying `FormControl` and persisted database value in the attribute's default unit.
- **[`meta/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib/meta)**:
  - TypeScript types and models for entities, pages, menus, roles, and schema versions.
- **[`menu-bar/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib/menu-bar)** & **[`authentication/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib/authentication)**:
  - `MenuBarComponent`: Responsive navigation header using a non-wrapping Flexbox brand block (`.menu-heading`) and viewport-width detection (`(max-width: 991.98px)` via `matchMedia`). Renders horizontal `ngbDropdown` menus + `lib-login-button` on desktop (`>= 992px`), and flips to a mobile hamburger toggle + single-open accordion drawer (`ngbCollapse`, auto-closing on navigation/backdrop/Escape, with `lib-login-button` in the drawer footer) on narrow screens (`< 992px`).
  - JWT authentication guards/interceptors.
- **[`showcase/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib/showcase)**:
  - Built-in Component Showcase (`/showcase` & `/showcase/:componentId`) providing an interactive workbench, visual gallery, schema documentation, and embedded Cucumber BDD specifications for UI controls.

### 4.2. Core Backend Library: [`nestjs-server`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src)
Located at [`nestjs-server/libs/nestjs-server/src`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src):
- **[`data/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/data)**:
  - [`data.service.ts`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/data/data.service.ts): Universal CRUD engine handling creates, updates, soft/permanent deletes, cascading children, `ManyToMany` link-table synchronization (stopping traversal at `Media` and preserving untouched link-table attributes unless `_link` / `<ThroughEntity>` is supplied), reference-counted unlinked `Media` cleanup (`delete_when_unlinked`), and audit logs.
  - [`query.service.ts`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/data/query.service.ts): Dynamic query engine executing criteria queries, depth-bounded include queries (`buildFindOneIncludes`, using `separate: true` on `OneToMany` includes to avoid Cartesian row explosion across sibling collections and flattening `ManyToMany` join data onto `_link` / `<ThroughEntity>`), recursive CTE hierarchy trees with child collections, eager loading of relations, pagination, and sorting.
  - [`data.controller.ts`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/data/data.controller.ts): REST endpoints for entity operations.
- **[`meta/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/meta)**:
  - `meta-entity/`, `meta-page/`, `meta-menu/`, `meta-role/`: Manages entity schemas, page layouts, navigation menus, and permission models via `FileRepositoryService` (local disk or S3). `MetaEntityService` supports `AttributeType.ManyToMany` via `belongsToMany` + unidirectional link entities (`relationshipThrough`) with just-in-time `<owner>_id` FKs (`ON DELETE CASCADE`) and unique `(owner_id, target_id)` constraints.
  - **Caching & `META_EDIT_ENABLED`**: `MetaEntityService`, `MetaPageService`, `MetaRoleService`, and `MetaMenuService` require `META_EDIT_ENABLED` to be defined (`MetaEditControlValue`: `Entity,Menu,Page,Role` or `""`). Caching is enabled for any meta type *not* listed in `META_EDIT_ENABLED` (e.g., all AWS environments with `META_EDIT_ENABLED=""`), while local developer environments keep caching disabled for editable types so disk edits take effect immediately. `MetaEntityService`, `MetaPageService`, and `MetaRoleService` expose `findAllMap()` alongside `findAll()` and `findOne()` (backed by the shared cache when enabled), and all four services provide `cacheReset()` invoked on mutations.
- **[`orm/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/orm) & [`knex/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/knex)**:
  - Database connection providers, dynamic table migration/creation, and SQL query generation for PostgreSQL and SQLite.
- **[`audit/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/audit)**, **[`file/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/file)**, **[`media/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/media)**:
  - Built-in audit tracking, file uploads, S3 (`s3://` and full `arn:aws:s3:::`) / local media storage (`MEDIA_LOCAL_DIR || MEDIA_DIR || './media'`), and background task management.

### 4.3. Canonical Metadata Showcase: [`testing/vet-clinic/meta`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta)
When you need to understand how metadata should be defined or look up real-world examples, **this is the gold standard reference**:
- **[`entities/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities)**:
  - Examples: [`Pet.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities/Pet.json), [`PetMedia.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities/PetMedia.json), [`Media.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities/Media.json), [`Owner.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities/Owner.json), [`Species.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities/Species.json), [`Clinic.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/entities/Clinic.json).
  - Demonstrates: Primitive attributes (`Text`, `Html`, `Boolean`, `Identifier`, `Date`), relationships (`ManyToOne`, `OneToMany`, `ManyToMany` with `relationshipThrough`), validation rules, and typeahead search configurations.
- **[`page/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/page)**:
  - Examples: [`Pet.search.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/page/Pet.search.json), [`Pet.view_edit.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/page/Pet.view_edit.json), [`Method.tree.json`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/page/Method.tree.json).
  - Demonstrates: Page layouts, cell spans, template types (`form`, `table`), and component bindings (`Select`, `Text`, `Date`).
- **[`menu/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/menu)** and **[`role/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic/meta/role)**:
  - Real-world menu structures and role-based permissions.

### 4.4. Testing Harnesses: [`testing/`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing)
Testing is decoupled into two independent sub-projects:
1. **[`testing/test-server`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/test-server)**:
   - Fast, headless BDD integration tests using Cucumber against SQLite.
   - Tests backend service behaviors directly (`DataService`, `QueryService`, `RuleService`, sorting indexes, cascade deletes).
   - Run via: `cd testing/test-server && npm test`.
2. **[`testing/vet-clinic`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/testing/vet-clinic)**:
   - Full-stack end-to-end browser automation suite using Playwright and Cucumber.
   - Runs a dedicated NestJS backend server and Angular frontend to test end-user workflows against the Vet Clinic application.
   - Run via: `cd testing/vet-clinic && npm test`.
   - Includes component-level BDD regression tests (`features/components/`) verifying UI controls against the `/showcase` workbench.

---

### 4.5. Authorization Architecture & Wildcard Mechanics
Security and access control in Perfect-Stack are declarative, enforced symmetrically across both the Angular frontend (`ngx-perfect-stack` route guards, menu rendering, component wrappers) and the NestJS backend (`nestjs-server` `@ActionPermit` route guards):
- **Permission Model**: Permissions consist of an `{ action, subject }` pair compiled into `"<action>.<subject>"`.
- **Role Inheritance**: Defined via `inherits: "<ParentRole>"`. Permissions of parent and ancestor roles are merged automatically.
- **Wildcard Scaling with `"Any"`**:
  - **`Subject: Any`**: Matches all business domain entities (e.g. `Pet`, `CaptureEvent`, `Person`). Allows administrative and editor roles to automatically cover newly created entities without updating role definitions.
  - **`Action: Any`**: Expands to all CRUD data operations (`Read`, `Edit`, `Archive`, `Delete`).
- **Safeguards**:
  - **Special Subjects Protection**: `SYSTEM_SPECIAL_SUBJECTS` (`Meta`, `Batch`, `Migrate`, `Import`, `Audit`, `Authentication`, `AccountAdministration`) are strictly protected from `*.Any` wildcards and always require explicit grants (e.g. `Edit.Meta`).
  - **Menu Isolation**: `ActionType.Menu` permissions are isolated from data wildcards (`Action: Any` will never inadvertently expose navigation menus); menu visibility requires explicit `Menu.<MenuName>` or `Menu.Any` permissions.
- **Normalized Matching**: Input actions and subjects are trimmed and matched case-insensitively across both frontend and backend.

---

## 5. End-to-End Execution Flow

```mermaid
flowchart TD
    subgraph Metadata["1. Metadata Layer (JSON)"]
        ME["Meta Entity JSON<br/>(e.g., Pet.json)"]
        MP["Meta Page JSON<br/>(e.g., Pet.search.json)"]
    end

    subgraph Backend["2. NestJS Backend (@perfect-stack/nestjs-server)"]
        MetaService["MetaEntityService / MetaPageService<br/>(Reads meta/ from disk)"]
        Orm["OrmService & Knex<br/>(Generates DB tables & migrations)"]
        DataSvc["DataService & QueryService<br/>(Handles CRUD, queries, rules, audits)"]
        DataCtrl["DataController<br/>(Generic REST endpoints: /data/{entity})"]
    end

    subgraph Database["3. Relational Storage"]
        DB[("PostgreSQL / SQLite Database")]
    end

    subgraph Frontend["4. Angular Frontend (ngx-perfect-stack)"]
        NgDataSvc["DataService (Client)<br/>(HTTP requests to backend)"]
        FormEngine["Dynamic Form & Table Renderer<br/>(Maps templates & cells to Angular components)"]
        UI["Rendered Application UI<br/>(Search tables, Edit forms, Pickers)"]
    end

    ME --> MetaService
    MP --> MetaService
    MetaService --> Orm
    Orm --> DB
    DataCtrl --> DataSvc
    DataSvc --> DB
    
    MP --> FormEngine
    DataCtrl <--> NgDataSvc
    NgDataSvc <--> FormEngine
    FormEngine --> UI
```

---

## 6. Key Developer Workflows & Commands

### Building and Publishing Locally (`yalc`)
Local packages are shared between modules during development using `yalc`:
- **Build Backend Library**:
  ```bash
  cd nestjs-server
  npm run build:lib
  # Or watch and push automatically:
  npm run build:lib:yalc
  ```
- **Build Frontend Library**:
  ```bash
  cd angular-workspace
  npm run build:lib
  # Or watch and push automatically:
  npm run build:lib:yalc
  ```

### Running Tests & Port Allocations
To eliminate port collisions between CARMON (`3080` backend, `4200` frontend, `4010` docmon mock) and Perfect Stack test environments, Perfect Stack test projects use dedicated port numbers:
- **Vet Clinic Backend**: Port `3180` (configured in `testing/vet-clinic/server/local.env` and `main.ts`).
- **Vet Clinic Frontend / Static SPA**: Port `4280` (configured in `angular-workspace/angular.json`, `client/proxy.conf.json`, `support/static-server.ts`).
- **Run Backend Service Integration Tests**:
  ```bash
  cd testing/test-server
  npm test
  ```
- **Run End-to-End Browser Tests**:
  ```bash
  cd testing/vet-clinic
  npm test
  ```

---

## 7. Data Import & Job Lifecycle Subsystem

Data Import provides a robust, two-phase bulk data processing pipeline (`validating` -> `importing`, exposed to row converters via `DataImportContext.importPhase: 'validate' | 'import'`) with full historical tracking, row-level error and non-blocking warning analysis, and conflict-checked entity rollback.

### 7.1. Job Metadata Tracking
The `Job` Meta Entity tracks structured execution metrics and metadata:
- `filename` (Text): Name of the source file processed.
- `executed_by` (Text): User who triggered or uploaded the job (from JWT or local session).
- `data_format` (Text): The import format identifier (e.g. `EventDataImport`).
- `row_count`, `imported_count`, `error_count`, `valid_count`, `skipped_count` (Integer): Granular row statistics.
- `status`: Supports `Submitted`, `Processing`, `Completed`, `Error`, `Stopped`, and `RolledBack`.

### 7.2. Duplicate Checks & Non-Blocking Warnings
- `DuplicateCheckAction` supports `'block'`, `'skip'`, and `'warn'`.
- `DuplicateCheckResult` supports `additionalResults` with custom `message` strings so a single check can inspect multiple keys (e.g. both `field_number` and `record_number`) and report `DUPLICATE_IN_FILE_WARNING` / `DUPLICATE_IN_DB_WARNING` (`ResultType.Warning`) in `DataImportRow.warnings` without preventing import.

### 7.3. Endpoints ([`DataImportJobController`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/nestjs-server/libs/nestjs-server/src/job/data-import-job.controller.ts))
- `POST /job/data-import/upload-file`: Accepts a file upload, persists tracking metadata into the `Job`, and initiates `Data Import - Validate`.
- `POST /job/data-import/import`: Submits `Data Import - Import` for execution.
- `GET /job/data-import/search`: Reverse-chronological search over import jobs with pagination (`pageNumber`, `pageSize`), multi-select status filtering (`status=Completed,RolledBack`), and text search (`search=...`). Excludes the large `data` blob for fast response times.
- `POST /job/data-import/rollback/:jobId`: Safely deletes all entities created by the import. It calls `DataService.destroyCheck()` on each created entity to ensure no downstream foreign key relationships exist before deletion; if dependencies are found, returns HTTP 409 Conflict. If clean, deletes entities and transitions the job to `RolledBack`.

### 7.4. UI Components ([`ngx-perfect-stack`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack))
- **`DataImportSearchComponent` (`/data/import/jobs`)**: Interactive search screen displaying import timestamp, user, filename, format, status pill badges, and row statistics. Enables users to inspect past imports and jump directly into the full import viewer.
- **`DataImportComponent` (`/data/import`)**:
  - Direct links to created entities (`/data/:entityName/view/:id`).
  - Row filter bar (`All`, `Errors`, `Warnings`, `Imported`, `Valid`, `Skipped`) plus yellow warning status pills/tooltips alongside blocking error messages.
  - Rollback modal trigger to safely remove all created entities.

---

## 8. UI Design Conventions

### 8.1. Select Dropdowns
All native `<select>` dropdowns across [`ngx-perfect-stack`](file:///Users/richardperfect/dev/perfect-consulting/perfect-stack/angular-workspace/projects/ngx-perfect-stack/src/lib) must follow three consistency rules:

1. **Null / Blank Option at the Top**:
   - Place the unset `<option [ngValue]="null"></option>` (or `<option value=""></option>` where string empty-value binding is used) as the first option before the `@for` options loop so every dropdown shares a consistent layout and selection order.
2. **Open Downwards by Preference**:
   - Dropdown menus should open downward whenever viewport space allows.
   - On macOS, native `<select>` popups anchor the **currently selected `<option>`** over the control box (`selectedIndex === 0` opens downward; `selectedIndex === last` opens upward; `selectedIndex === -1` falls back to downward), whereas Windows native `<select>` opens downward by default unless near the bottom edge of the viewport.
   - Placing the `null` option at index `0` **and** normalizing unset form values (`''` / `undefined` $\rightarrow$ `null` in `writeValue`, as in `EnumerationControlComponent`, or initializing properties to `null`) ensures `selectedIndex` resolves to `0` rather than the bottom or mismatched state, producing consistent downward popups on both macOS and Windows.
3. **No Placeholder or Help Text**:
   - Leave the null `<option>` empty rather than displaying clutter such as `-- Select ... --`, `Choose...`, `Select ...`, or `-`.
   - **Exceptions**: Explicit option labels are only used where they convey active runtime status or distinct domain filter semantics—for example, transient `Loading ...` feedback while async options load in `SelectControlComponent`, or an explicit `"All"` filter option in `TreeToolComponent`.

These conventions are enforced across data entry and metadata/template designer selectors including `SelectControlComponent`, `EnumerationControlComponent`, `AssertionControlComponent`, `ColourBandDialogComponent`, `UploadPanelComponent`, `PropertySheetComponent`, `DataQueryMapComponent`, `MetaRoleEditComponent`, `MetaEntityEditComponent`, `TemplateOptionsModalComponent`, and `CellSettingsComponent`.

---

## 9. Architecture Evolution Rule
Whenever:
1. New core modules or services are added to `nestjs-server` or `ngx-perfect-stack`,
2. Metadata schemas (attributes, page layout conventions, rule engines) are modified, or
3. Test suites and directory layouts are reorganized,

**This `Architecture.md` file must be updated** to ensure both human developers and AI assistants retain an accurate, up-to-date mental model of the system.
