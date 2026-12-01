import {
  APPROVAL_ACTIONS,
  type ApprovalActionName,
} from "@/lib/auth/permissions";

export type ApprovalExecutor = (
  approvalId: string,
  actorId: string,
) => Promise<void>;

const notImplemented = (action: ApprovalActionName): ApprovalExecutor => {
  return async () => {
    throw new Error(`Approval executor for ${action} is not implemented yet.`);
  };
};

// Plain module with no server directive. The registry object lives here so
// server action files can import it for internal use without publishing it
// as an action. Every export of a use server file must be an async function.
const curriculumLockedEdit: ApprovalExecutor = async (approvalId, actorId) => {
  const mod = await import("@/server/academics/curriculumActions");
  return mod.executeCurriculumLockedEdit(approvalId, actorId);
};

const admission: ApprovalExecutor = async (approvalId, actorId) => {
  const mod = await import("@/server/academics/approvalActions");
  return mod.executeAdmissionApply(approvalId, actorId);
};

const promotionApply: ApprovalExecutor = async (approvalId, actorId) => {
  const mod = await import("@/server/academics/promotionActions");
  return mod.executePromotionApply(approvalId, actorId);
};

const ownedLater = (
  action: ApprovalActionName,
  note: string,
): ApprovalExecutor => {
  return async (approvalId, actorId) => {
    const { logAudit } = await import("@/server/audit");
    await logAudit({
      action: `${action}-deferred`,
      actor: { id: actorId },
      after: { action, blocked: true, note },
      before: null,
      entity: "approval",
      entityId: approvalId,
    });
    throw new Error(note);
  };
};

export const approvalExecutors: Record<ApprovalActionName, ApprovalExecutor> =
  Object.fromEntries(
    APPROVAL_ACTIONS.map((action) => [
      action,
      action === "curriculum_locked_edit" ? curriculumLockedEdit
      : action === "promotion_apply" ? promotionApply
      : action === "admission" ? admission
      : action === "hire" ?
        ownedLater(
          action,
          "Hiring lives in a later HR slice with owner budget approval. This request fails here so it can be resubmitted when that slice lands.",
        )
      : action === "fee_concession" ?
        ownedLater(
          action,
          "Fee concessions live in a later fees slice with owner budget approval. This request fails here so it can be resubmitted when that slice lands.",
        )
      : notImplemented(action),
    ]),
  ) as Record<ApprovalActionName, ApprovalExecutor>;
