"""Who may move a ticket where. One table, so the rules are readable and testable in one place.

Developer proposes, QA approves:
  developer (assignee): OPEN/REOPENED/NEEDS_INFO -> IN_PROGRESS -> READY_FOR_QA
  QA: READY_FOR_QA -> CLOSED (that is verifying the fix: verified_at is stamped) | REOPENED ; closed states -> REOPENED ;
      VERIFIED is a legacy state kept for old data: VERIFIED -> CLOSED | REOPENED ;
      QA may also close, mark won't fix / duplicate / needs info directly from any open state.
  Won't fix, Duplicate and Needs info from a developer go through an ApprovalRequest instead.
"""

from .models import CLOSED_STATUSES, Ticket

S = Ticket.Status

DEVELOPER_MOVES = {
    S.OPEN: {S.IN_PROGRESS},
    S.REOPENED: {S.IN_PROGRESS},
    S.NEEDS_INFO: {S.IN_PROGRESS},
    S.IN_PROGRESS: {S.READY_FOR_QA},
}

QA_MOVES = {
    S.READY_FOR_QA: {S.REOPENED, S.CLOSED, S.WONT_FIX, S.DUPLICATE, S.NEEDS_INFO},
    S.VERIFIED: {S.CLOSED, S.REOPENED},
    **{s: {S.CLOSED, S.WONT_FIX, S.DUPLICATE, S.NEEDS_INFO} for s in (S.OPEN, S.IN_PROGRESS, S.REOPENED, S.NEEDS_INFO)},
    **{s: {S.REOPENED} for s in CLOSED_STATUSES},
}
# NEEDS_INFO -> NEEDS_INFO is meaningless; keep the table honest.
QA_MOVES[S.NEEDS_INFO] = QA_MOVES[S.NEEDS_INFO] - {S.NEEDS_INFO}

REASON_REQUIRED = {S.REOPENED}


def allowed_moves(ticket, user) -> list[str]:
    """Statuses `user` may move `ticket` to right now (ignores pending approvals, which services check)."""
    if user.role == "DEVELOPER":
        mine = next((a for a in ticket.assignments.all() if a.user_id == user.id), None)
        if mine is None:
            return []
        moves = set(DEVELOPER_MOVES.get(ticket.status, ()))
        if mine.part_done_at:
            moves.discard(S.READY_FOR_QA)  # already said "my part is ready"
        return sorted(moves)
    return sorted(QA_MOVES.get(ticket.status, ()))
