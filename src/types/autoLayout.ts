import type { DoorType, SpaceType, WindowType } from './boq';

export type WallEdge = 'top' | 'right' | 'bottom' | 'left';

export type ResizeHandle =
  | 'top'
  | 'right'
  | 'bottom'
  | 'left'
  | 'top_left'
  | 'top_right'
  | 'bottom_left'
  | 'bottom_right';

/**
 * 4-state door swing orientation relative to the owning room/stall wall edge:
 * - 0: hinge at start of opening, swings inward (into room/stall)
 * - 1: hinge at end of opening, swings inward (into room/stall)
 * - 2: hinge at start of opening, swings outward (away from room/stall)
 * - 3: hinge at end of opening, swings outward (away from room/stall)
 */
export type SwingState = 0 | 1 | 2 | 3;

export type RoomRotation = 0 | 90 | 180 | 270;

export type SubSpaceArrangement = 'single_full' | 'single_corridor' | 'double_corridor';

/**
 * Primary axis along which bathroom stalls are arrayed side-by-side:
 * - 'horizontal': stalls sit side-by-side along X, vertical dividing partitions between them.
 * - 'vertical': stalls sit top-to-bottom along Y, horizontal dividing partitions between them.
 */
export type SubSpaceDirection = 'horizontal' | 'vertical';

export interface SubSpaceLayoutConfig {
  arrangement: SubSpaceArrangement;
  direction: SubSpaceDirection;
  /** Corridor clear width in meters (for single_corridor / double_corridor). */
  corridorWidth: number;
  /** Corridor side for single_corridor ('end' = bottom/right, 'start' = top/left). */
  corridorSide?: 'start' | 'end';
  /**
   * Normalized centerline positions in (0, 1) along the stall-row axis for divider partitions.
   * Length equals (rowStallCount - 1). Auto-derived from survey sub-room widths when omitted.
   */
  dividerPositions?: number[];
  /** Divider centerline ratios for the second facing row in double_corridor mode. */
  dividerPositionsRow2?: number[];
  /** Per-stall-door swing overrides keyed by openingId. */
  stallDoorSwings?: Record<string, SwingState>;
  /** Per-stall-door leading-edge offset overrides (meters from stall start along its front edge). */
  stallDoorOffsets?: Record<string, number>;
}

export interface RoomPlacement {
  roomId: string;
  sourceSpaceId: string;
  instanceIndex?: number;
  /** Top-left X of clear net interior rectangle (meters, Y-down metric). */
  x: number;
  /** Top-left Y of clear net interior rectangle (meters, Y-down metric). */
  y: number;
  rotation: RoomRotation;
  /** When true, prevents accidental moving, resizing, rotating, or divider dragging. */
  locked?: boolean;
  /** Persisted internal partitioning layout for bathrooms / multi-stall sub-spaces. */
  subSpaceLayout?: SubSpaceLayoutConfig;
}

export interface OpeningPlacement {
  openingId: string;
  sourceEntryId: string;
  kind: 'door' | 'window';
  roomId: string;
  wallEdge: WallEdge;
  /**
   * Distance in meters from the canonical edge start corner
   * (left for top/bottom, top for left/right) to the leading edge of the opening.
   */
  offsetFromStart: number;
  swingState: SwingState;
  /** True when the user manually dragged or added this opening (skip auto-relocation). */
  manual?: boolean;
}

export interface WallOverride {
  thicknessCm: number;
  isExterior?: boolean;
  /** True when the user removed this wall segment strictly inside the Auto-Layout drawing. */
  deleted?: boolean;
  /** Optional per-wall hex color override (#rrggbb) applied to this wall segment only. */
  color?: string;
  /**
   * Optional explicit flag marking this wall as new masonry construction ('أعمال بناء' — green in Auto-Layout & AutoCAD).
   * When omitted, automatically derived from BOQ masonry entries on adjacent rooms.
   */
  isNewConstruction?: boolean;
}

export type BulkWallTarget = 'all' | 'main_only' | 'partitions_only';

export interface BulkWallThicknessRule {
  allCm?: number;
  mainCm?: number;
  partitionCm?: number;
}

export type WallThicknessSource = 'individual' | 'room_bulk' | 'floor_bulk' | 'default';

export type MeasurementMode = 'aligned' | 'horizontal' | 'vertical';

export interface PinnedMeasurement {
  id: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Perpendicular offset in meters from the measured segment (default 0.45 m when omitted on new lines). */
  offset?: number;
  /** Display projection mode: aligned (true distance), horizontal (ΔX), or vertical (ΔY). */
  mode?: MeasurementMode;
  /**
   * True for permanently pinned measurements (included in exports & kept when clearing temporary ones).
   * Legacy records without this field are treated as pinned: true.
   */
  pinned?: boolean;
}

export type WallColorStyle =
  | 'by_thickness'
  | 'autocad_dark'
  | 'blueprint'
  | 'concrete'
  | 'custom';

export interface ParametricFloorLayout {
  roomPlacements: RoomPlacement[];
  openingPlacements: OpeningPlacement[];
  wallOverrides: Record<string, WallOverride>;
  /** Room-level bulk wall thickness rules (precedence between individual and floor). */
  roomWallRules?: Record<string, BulkWallThicknessRule>;
  /** Floor/block-level bulk wall thickness rule (precedence between room and default). */
  floorWallRule?: BulkWallThicknessRule;
  /** Pinned architectural tape-measure lines saved with the layout. */
  pinnedMeasurements?: PinnedMeasurement[];
  /** When true (default), merged unique masonry flows into floor/block BOQ. */
  useInBoq?: boolean;
  gridSnapStep?: 0.05 | 0.1;
  /** Display coloring mode for walls on the Auto-Layout canvas. */
  wallColorStyle?: WallColorStyle;
  /** Hex color used when wallColorStyle is 'custom'. */
  customWallColor?: string;
  updatedAt?: string;
}

export interface CatalogSubRoom {
  id: string;
  index: number;
  label: string;
  length: number;
  width: number;
  height: number;
  lengthSource: 'entered' | 'inherited' | 'default';
  widthSource: 'entered' | 'inherited' | 'default';
}

export interface CatalogOpening {
  openingId: string;
  sourceEntryId: string;
  roomId: string;
  kind: 'door' | 'window';
  subType: DoorType | WindowType;
  label: string;
  width: number;
  height: number;
  isDouble: boolean;
  isAluminumDoor: boolean;
}

export interface CatalogRoom {
  orderIndex: number;
  roomId: string;
  sourceSpaceId: string;
  instanceIndex: number;
  instanceCount: number;
  name: string;
  displayName: string;
  spaceType: SpaceType;
  isBathroom: boolean;
  isSubSpace: boolean;
  /** Clear net interior length (m) in unrotated survey orientation. */
  length: number;
  /** Clear net interior width (m) in unrotated survey orientation. */
  width: number;
  /** Clear floor-to-ceiling height (m). */
  height: number;
  netArea: number;
  hasValidDims: boolean;
  /** True when outer dims were estimated from sub-rooms or area_perimeter envelope. */
  hasDerivedOuterDims?: boolean;
  /** True when the space is measured via direct area & perimeter (locked against accidental canvas resize). */
  isAreaPerimeter?: boolean;
  /** Short Arabic heights/ceiling summary badge shown on the Auto-Layout card. */
  areaPerimeterBadge?: string;
  mainPerimeterM?: number;
  subPerimeterM?: number;
  doorCount: number;
  windowCount: number;
  aluminumDoorCount: number;
  /** True when this space has new masonry/block construction entries in the BOQ (renders green automatically). */
  hasNewMasonry?: boolean;
  openings: CatalogOpening[];
  subRooms: CatalogSubRoom[];
}

export interface SolvedSubRoom {
  id: string;
  roomId: string;
  index: number;
  rowIndex: 0 | 1;
  label: string;
  /** Clear net interior rectangle of the stall (meters, Y-down). */
  x: number;
  y: number;
  w: number;
  h: number;
  height: number;
  netArea: number;
  frontEdge: WallEdge;
  hasWarning: boolean;
  warningReason?: string;
}

export interface SolvedRoom {
  catalog: CatalogRoom;
  placement: RoomPlacement;
  /** Clear net interior top-left X (m). */
  x: number;
  /** Clear net interior top-left Y (m). */
  y: number;
  /** Active clear net interior width along X (m) after rotation. */
  w: number;
  /** Active clear net interior height along Y (m) after rotation. */
  h: number;
  height: number;
  netArea: number;
  isSubSpace: boolean;
  isBathroom: boolean;
  locked: boolean;
  /** Resolved effective sub-space config when room has sub-rooms. */
  resolvedSubSpaceLayout?: SubSpaceLayoutConfig;
  subRooms: SolvedSubRoom[];
  /** Optional corridor rectangle when arrangement uses a corridor. */
  corridorRect?: { x: number; y: number; w: number; h: number };
}

export interface MergedWallSegment {
  id: string;
  segmentKey: string;
  orientation: 'h' | 'v';
  /** Start along canonical axis (X for 'h', Y for 'v') in meters. */
  start: number;
  /** End along canonical axis (X for 'h', Y for 'v') in meters. */
  end: number;
  length: number;
  /** Effective structural thickness in meters (used for BOQ and labels). */
  thickness: number;
  thicknessCm: number;
  /** Default rule-computed thickness in cm before bulk/manual overrides. */
  defaultThicknessCm: number;
  /** Which precedence level determined `thicknessCm`. */
  thicknessSource: WallThicknessSource;
  /** Wall height in meters (max of adjacent room heights when shared, or sub-room height for partitions). */
  height: number;
  isShared: boolean;
  isExterior: boolean;
  /** True for sub-space shared walls and internal bathroom partitions (for bulk filtering). */
  isPartition: boolean;
  /** True strictly for internal dividing/corridor-front partitions inside a room. */
  isInternalPartition?: boolean;
  partitionKind?: 'divider' | 'corridor_front';
  partitionRowIndex?: 0 | 1;
  partitionDividerIndex?: number;
  isDraggablePartition?: boolean;
  isManualOverride: boolean;
  /** True when hidden/deleted strictly inside Auto-Layout without altering Field Survey data. */
  isDeleted?: boolean;
  /** Optional per-wall hex color override (#rrggbb). */
  color?: string;
  /** Effective new masonry construction flag (highlights green in Auto-Layout & AutoCAD A-WALL-NEW). */
  isNewConstruction?: boolean;
  /** True when adjacent room BOQ has block/masonry construction entries. */
  isAutoNewMasonry?: boolean;
  roomAId: string;
  edgeA: WallEdge;
  roomBId?: string;
  edgeB?: WallEdge;
  /** Visual & hit-test bounding box in world metric Y-down coordinates. */
  rx: number;
  ry: number;
  rw: number;
  rh: number;
  grossArea: number;
  openingDeductionArea: number;
  netArea: number;
  hostedOpeningIds: string[];
}

export interface CornerJointCap {
  id: string;
  rx: number;
  ry: number;
  rw: number;
  rh: number;
  thicknessCm: number;
}

export interface SolvedOpening {
  catalog: CatalogOpening;
  placement: OpeningPlacement;
  room: SolvedRoom;
  wallEdge: WallEdge;
  orientation: 'h' | 'v';
  /** Clamped leading-edge offset along canonical edge/stall axis (m). */
  offsetFromStart: number;
  /** Leading edge position along canonical world axis (m). */
  worldStart: number;
  /** Trailing edge position along canonical world axis (m). */
  worldEnd: number;
  /** Effective rendered span (clamped to host edge/stall width if oversized). */
  renderWidth: number;
  /** World cutout rectangle spanning the full wall band thickness. */
  cutX: number;
  cutY: number;
  cutW: number;
  cutH: number;
  /** Room-side (or stall-side) interior face coordinate perpendicular to the wall. */
  interiorFace: number;
  /** Outward normal direction perpendicular to the wall (-1 or +1). */
  outwardSign: -1 | 1;
  hostThickness: number;
  isOnSharedWall: boolean;
  isExterior: boolean;
  isStallDoor: boolean;
  isAluminumDoor: boolean;
  subRoomId?: string;
  hostPartitionId?: string;
  hostSegmentIds: string[];
  distanceFromStartCorner: number;
  distanceFromEndCorner: number;
  /** Span bounds for live corner offset dimension rendering (room edge or stall edge). */
  dimSpanStart: number;
  dimSpanEnd: number;
  hasWarning: boolean;
  warningReason?: string;
  /** True when another room placed a matching door on the exact same shared wall slot. */
  isPairedDuplicate?: boolean;
  /** True when a window shares wall space with a door (e.g. high/transom window above a door). Rendered dashed, never an error. */
  isOverlappingDoor?: boolean;
  /** True when all host wall segments for this opening have been deleted in Auto-Layout. */
  isOnDeletedWall?: boolean;
}

export interface SnapGuideLine {
  orientation: 'h' | 'v';
  coord: number;
  from: number;
  to: number;
  kind: 'wall_merge' | 'align' | 'grid';
  thicknessCm?: number;
}

export interface SnapMoveResult {
  x: number;
  y: number;
  guides: SnapGuideLine[];
}

export interface MeasureOsnapSettings {
  /** Room/wall corners & endpoints (square symbol). */
  endpoint: boolean;
  /** Midpoints of walls & openings (triangle symbol). */
  midpoint: boolean;
  /** Inner/outer wall faces (nearest) & wall centerlines. */
  edge: boolean;
  /** Door/window jambs, centers & internal partitions. */
  opening: boolean;
  /** Constrain active measurement horizontally (0°) or vertically (90°). */
  ortho: boolean;
}

export interface MeasureSnapPoint {
  x: number;
  y: number;
  snapped: boolean;
  kind?: 'corner' | 'midpoint' | 'wall' | 'centerline' | 'opening' | 'partition';
  /** Short Arabic label displayed beside the OSNAP marker (e.g. زاوية، منتصف، وجه جدار). */
  label?: string;
}

export interface PerRoomFaceSummary {
  roomId: string;
  displayName: string;
  netFloorArea: number;
  grossInteriorFaceArea: number;
  openingDeductionArea: number;
  netInteriorFaceArea: number;
  subRoomCount: number;
  partitionNetArea: number;
}

export interface CustomThicknessBucket {
  thicknessCm: number;
  linearMeters: number;
  netArea: number;
}

export interface AutoLayoutBoqSummary {
  placedRoomCount: number;
  totalValidRoomCount: number;
  netFloorArea: number;
  beforeMerge: {
    linear10: number;
    linear15: number;
    linearTotal: number;
    grossAreaTotal: number;
  };
  afterMerge: {
    linear10: number;
    linear15: number;
    linear20: number;
    linearOther: number;
    linearTotal: number;
    /** Total linear meters of internal bathroom/sub-space partitions (included in linear10/15/20/other). */
    partitionLinear: number;
    /** Net area (m²) of internal bathroom/sub-space partitions after deducting stall doors. */
    partitionNetArea: number;
    savedLinear: number;
    sharedLinear: number;
    netBlock10: number;
    netBlock15: number;
    netBlock20: number;
    netBlockOther: number;
    customBuckets: CustomThicknessBucket[];
    exteriorPerimeter: number;
    exteriorFacadeGross: number;
    exteriorFacadeNet: number;
    interiorFacesGross: number;
    interiorFacesNet: number;
    perRoomFaces: PerRoomFaceSummary[];
    deletedWallCount?: number;
    deletedWallLinear?: number;
  };
}

export interface SolvedAutoLayout {
  catalog: CatalogRoom[];
  catalogById: Map<string, CatalogRoom>;
  rooms: SolvedRoom[];
  roomsById: Map<string, SolvedRoom>;
  placedRoomIds: Set<string>;
  walls: MergedWallSegment[];
  cornerCaps: CornerJointCap[];
  openings: SolvedOpening[];
  boq: AutoLayoutBoqSummary;
  warningCount: number;
}

export interface AutoLayoutBoqDetailRow {
  boqKey: string;
  name: string;
  unit: string;
  itemKind: 'basic' | 'added' | 'modified_spec';
  floorLabel: string;
  itemAndDims: string;
  count: number;
  qty: number;
  notes: string;
}
