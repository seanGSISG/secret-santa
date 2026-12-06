// This import must stay first. See `config.ts`.
import "./config";

// Each name exports the schema and its type: `Session` is a value and also the type of its answer.
export { emailAddress, MagicLinkVerifyQuery, ProfileBody, SignInLinkRequest } from "./auth";
export {
  AvatarsAnswer,
  CHARACTER_AVATAR_NAMES,
  CHARACTER_AVATARS,
  CharacterAvatar,
  characterOf,
} from "./avatars";
export {
  AfterDrawAnswer,
  AssignmentPair,
  AssignmentsAnswer,
  DrawAnswer,
  DrawBody,
  DrawNeedsConfirmation,
  DrawPair,
  DrawPreview,
  DrawPreviewBody,
  MyAssignment,
  MyAssignmentAnswer,
  NeedsNewDraw,
  PairMember,
  Recipient,
  StalePreview,
} from "./draw";
export {
  ElfMail,
  GuessBody,
  NoteToPersonAnswer,
  NoteToPersonBody,
  NoteToSantaAnswer,
  NoteToSantaBody,
  PersonThread,
  PersonThreadNote,
  ReadThreadBody,
  RevealMember,
  RevealNote,
  RevealThread,
  SantaThread,
  SantaThreadNote,
  TheReveal,
} from "./elf-mail";
export {
  AcceptedInvite,
  AcceptInviteBody,
  CreateExchangeBody,
  DrawCheck,
  END_AFTER_PARTY_MS,
  Exchange,
  ExchangeDetail,
  ExchangeList,
  ExchangeSummary,
  Exclusion,
  ExclusionBody,
  InvitedMemberBody,
  InviteLink,
  InviteMembersAnswer,
  InviteMembersBody,
  InvitePreview,
  Member,
  ResendInviteBody,
  UpdateExchangeBody,
} from "./exchange";
export { formatBudget } from "./format";
export { Health } from "./health";
export {
  CreateIdeaBody,
  Idea,
  IdeaAnswer,
  IdeaListAnswer,
  LinkPreview,
  LinkPreviewBody,
  MyIdeasAnswer,
  RankIdeasBody,
  UpdateIdeaBody,
} from "./idea";
export { Profile, Session } from "./session";
export {
  ExchangeProgress,
  GiftStatusAnswer,
  IdeaBoughtAnswer,
  IdeaBoughtQuery,
  PersonIdeasAnswer,
  SantaIdea,
  UpdateGiftStatusBody,
} from "./shop";
