from datetime import UTC, datetime

from fastapi import HTTPException


def item(row, *omit):
    return {
        column.key: value.replace(tzinfo=UTC).isoformat() if isinstance(value, datetime) else value
        for column in row.__table__.columns
        if column.key not in omit
        for value in [getattr(row, column.key)]
    }


def paging(query, model, offset, limit):
    return query.order_by(model.created_at.desc(), model.id.desc()).offset(offset).limit(limit)


def require_row(row):
    if row is None:
        raise HTTPException(404, "Resource not found.")
    return row
