export interface User {
  id: string;
  name: string;
  email: string;
  role: string;
  /** Last successful sign-in. Null for anyone who has not signed in since this was added. */
  lastLoginAt?: string | null;
}

export type PrdStatus = 'draft' | 'published';
export type PrdClassification = 'new_product' | 'major_feature' | 'minor_enhancement';

export type PrdApprovalStatus = 'pending' | 'approved' | 'changes_requested';

/**
 * §17 Approval — one named approver and their decision.
 *
 * `ticket` is the task raised when the PRD is published, so it is absent while
 * the PRD is still a draft.
 */
export interface PrdApprover {
  id: string;
  prdId: string;
  userId: string;
  user: { id: string; name: string; email?: string };
  status: PrdApprovalStatus;
  note?: string | null;
  decidedAt?: string | null;
  ticketId?: string | null;
  ticket?: { id: string; title: string; status: string } | null;
  createdAt: string;
  updatedAt: string;
}

/**
 * §16 Administrative — a block of the PRD assigned to one board member.
 *
 * The author owns `role` and `assignee`; the assignee owns the two answers.
 * `ticket` is the task raised when the PRD is published, so it is absent while
 * the PRD is still a draft.
 */
export interface PrdAdminBlock {
  id: string;
  prdId: string;
  role: string;
  assigneeId: string;
  assignee: { id: string; name: string; email?: string };
  dataNeeded?: string | null;
  actionsNeeded?: string | null;
  ticketId?: string | null;
  ticket?: { id: string; title: string; status: string } | null;
  createdAt: string;
  updatedAt: string;
}

/** §10 Target Personas — the join row, so the persona travels with it. */
export interface PrdPersonaLink {
  id: string;
  personaId: string;
  persona: { id: string; name: string; segment?: string | null };
}

/**
 * A PRD: the document behind a feature.
 *
 * Every section is optional on the type as well as in the database — a draft is
 * saved from the first keystroke, and "required" is a condition of publishing.
 */
export interface Prd {
  id: string;
  title: string;
  version?: string | null;
  status: PrdStatus;
  overview?: string | null;
  goals?: string | null;
  userStories?: string | null;
  functionalReqs?: string | null;
  nonFunctionalReqs?: string | null;
  userFlows?: string | null;
  assumptions?: string | null;
  platforms?: string | null;
  classification?: PrdClassification | null;
  inScope?: string | null;
  outOfScope?: string | null;
  acceptanceCriteria?: string | null;
  successMetrics?: string | null;
  boardId: string;
  /**
   * The project this PRD is a *product* of. How documents are started now: an
   * admin adds a product to a project in order to have a PRD.
   */
  canvasProjectId?: string | null;
  canvasProject?: { id: string; name: string } | null;
  /**
   * The feature this PRD was started from, under the old arrangement where
   * adding a feature to a block started a document for it. No longer offered,
   * but the PRDs already attached this way keep their attachment and are still
   * opened from the feature.
   */
  canvasFeatureId?: string | null;
  createdById: string;
  createdBy: { id: string; name: string };
  board: { id: string; name: string };
  canvasFeature?: { id: string; text: string } | null;
  personas: PrdPersonaLink[];
  adminBlocks: PrdAdminBlock[];
  approvers: PrdApprover[];
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export type TechComfort = 'low' | 'medium' | 'high';

/**
 * The attributes of a user category. A fixed research template, so two
 * personas answer the same questions and are comparable; only `name` is
 * required, since a persona is filled in as research arrives.
 */
export interface Persona {
  id: string;
  name: string;
  segment?: string | null;
  description?: string | null;
  goals?: string | null;
  painPoints?: string | null;
  behaviours?: string | null;
  techComfort?: TechComfort | null;
  /** The board that owns this persona. Required since board scoping. */
  boardId: string;
  board?: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export type InitiativeStatus = 'in_progress' | 'achieved';

/**
 * An initiative that needs approval is a "draft" until its creator takes it
 * live, which they can only do once a majority of its approvers have approved.
 * Every other initiative is "live" from the moment it is created.
 */
export type InitiativeStage = 'draft' | 'live';

/** Someone asked to approve a draft initiative. */
export interface InitiativeApprover {
  id: string;
  userId: string;
  status: 'pending' | 'approved';
  decidedAt: string | null;
  createdAt?: string;
  user: { id: string; name: string };
}

export type InitiativeActivityType =
  | 'created'
  | 'edited'
  | 'approver_added'
  | 'approver_removed'
  | 'comment'
  | 'approved'
  | 'approval_withdrawn'
  | 'went_live';

/** One line of an initiative's activity log, comments included. */
export interface InitiativeActivity {
  id: string;
  type: InitiativeActivityType;
  body: string | null;
  createdAt: string;
  /** Null when the person's account has since been removed. */
  actor: { id: string; name: string } | null;
}

/** A ticket raised to fulfil an initiative — title and status only, by design. */
export interface InitiativeTicket {
  id: string;
  title: string;
  status: string;
  column: { board: { id: string; name: string } };
}

/** "A large, coordinated body of work aimed at a specific strategic goal." */
export interface Initiative {
  id: string;
  title: string;
  description: string;
  status: InitiativeStatus;
  /** The board that owns this initiative. Required since board scoping. */
  boardId: string;
  board?: { id: string; name: string } | null;
  createdById: string;
  createdBy: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
  /**
   * The tickets raised for it. Normally all on the initiative's own board —
   * tickets linked before board scoping may sit elsewhere, which is why each
   * one still reports its own board.
   */
  tickets: InitiativeTicket[];
  /** Chosen at creation. Absent on rows from before approval existed. */
  requiresApproval?: boolean;
  /** Absent on rows from before approval existed, which are all live. */
  stage?: InitiativeStage;
  wentLiveAt?: string | null;
  /** Everyone asked to approve it, and where each of them stands. */
  approvers?: InitiativeApprover[];
}

/** A Riverly Dictionary entry: a term on one board, defined by whoever added it. */
export interface DictionaryTerm {
  id: string;
  term: string;
  definition: string;
  /** The board that owns this term. Required since board scoping. */
  boardId: string;
  board?: { id: string; name: string } | null;
  createdBy: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export interface Comment {
  id: string;
  content: string;
  ticketId: string;
  authorId: string;
  author: { id: string; name: string };
  createdAt: string;
  updatedAt: string;
}

export interface Dependency {
  id: string;
  ticketId: string;
  dependsOnId: string;
  dependsOn: { id: string; title: string; status: string };
}

/** A ticket from /tickets/assigned, which carries the board it lives on. */
export interface AssignedTicket extends Ticket {
  column: {
    id: string;
    name: string;
    board: { id: string; name: string; type: string };
  };
  sprint?: { id: string; title: string; endDate: string | null } | null;
}

export interface Ticket {
  id: string;
  title: string;
  description?: string;
  status: string;
  columnId: string;
  assigneeId?: string;
  productManagerId?: string;
  assignedDate?: string;
  createdById: string;
  createdAt: string;
  updatedAt: string;
  order: number;
  type?: string;
  priority?: string;
  project?: string;
  epic?: string;
  flow?: string;
  sprintId?: string;
  productDocId?: string;
  productDoc?: { id: string; title: string; url: string };
  initiativeId?: string;
  initiative?: { id: string; title: string; status: InitiativeStatus };
  prdId?: string | null;
  prd?: { id: string; title: string; status: PrdStatus } | null;
  assignee?: User;
  productManager?: User;
  createdBy: { id: string; name: string };
  _count?: { comments: number };
  dependsOn?: Dependency[];
  dependedOnBy?: { id: string; ticket: { id: string; title: string; status: string } }[];
  comments?: Comment[];
  sprintHistories?: { id: string; sprintId: string; addedAt: string; sprint: { id: string; title: string } }[];
}

export interface Column {
  id: string;
  name: string;
  order: number;
  boardId: string;
  tickets: Ticket[];
}

export interface Board {
  id: string;
  name: string;
  type: string;
  columns: Column[];
  members: { id: string; role: string; user: User }[];
}

export interface Sprint {
  id: string;
  boardId: string;
  title: string;
  startDate: string | null;
  endDate: string | null;
  createdAt: string;
  status: string;
  _count: { tickets: number; members: number };
}

export interface Notification {
  id: string;
  type: string;
  title: string;
  body: string;
  ticketId?: string;
  boardId?: string;
  initiativeId?: string | null;
  read: boolean;
  createdAt: string;
}

export interface CanvasFeature {
  id: string;
  blockId: string;
  text: string;
  active: boolean;
  /**
   * Legacy. Features briefly chose whether they warranted a PRD; documents now
   * belong to a product instead, so adding a feature never starts one and this
   * is no longer read. Optional because nothing sends it any more.
   */
  requiresPrd?: boolean;
  order: number;
}

export interface CanvasBlock {
  id: string;
  projectId: string;
  title: string;
  order: number;
  features: CanvasFeature[];
}

export interface CanvasProject {
  id: string;
  boardId: string;
  name: string;
  order: number;
  blocks: CanvasBlock[];
}

export interface ProductFile {
  id: string;
  boardId: string;
  title: string;
  url: string;
  order: number;
}

export type ChangelogItemKind = 'added' | 'changed' | 'fixed' | 'removed';

export interface ChangelogItem {
  kind: ChangelogItemKind;
  text: string;
}

export interface ChangelogEntry {
  id: string;
  version?: string | null;
  title: string;
  summary?: string | null;
  items: ChangelogItem[];
  /** The board the entry belongs to. There is no company-wide entry any more. */
  boardId: string;
  board?: { id: string; name: string } | null;
  author?: { id: string; name: string } | null;
  publishedAt?: string | null;
  createdAt: string;
  updatedAt: string;
  /** True when the viewer isn't a member of the entry's board — items are withheld. */
  restricted: boolean;
  itemCount: number;
}
