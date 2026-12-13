from .models import Audit, identifier


def record(
    session,
    category,
    actor=None,
    agent=None,
    correlation=None,
    *,
    severity="info",
    decision=None,
    demo=False,
    **metadata,
):
    entry = Audit(
        category=category,
        severity=severity,
        actor_id=actor,
        agent_id=agent,
        correlation_id=correlation or identifier(),
        decision=decision,
        data=metadata,
        demo=demo,
    )
    session.add(entry)
    return entry
