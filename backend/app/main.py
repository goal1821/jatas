import logging
import time
from uuid import uuid4
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy.exc import DBAPIError, IntegrityError
from starlette.exceptions import HTTPException
from app.api import router
from app.config import settings
from app.errors import DomainError


logging.basicConfig(level=settings().log_level)
logger = logging.getLogger("jatas")
app = FastAPI(
    title="JATAS API",
    version="1.0.0",
    description="Job Application Tracking and Analytics System",
)
app.include_router(router)


def error_response(request, status, code, message, details=None):
    return JSONResponse(
        status_code=status,
        content={
            "error": {
                "code": code,
                "message": message,
                "details": details or {},
                "request_id": getattr(request.state, "request_id", str(uuid4())),
            }
        },
    )


@app.middleware("http")
async def request_logging(request: Request, call_next):
    request.state.request_id = str(uuid4())
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception:
        logger.exception("request_id=%s unexpected failure", request.state.request_id)
        response = error_response(
            request, 500, "INTERNAL_ERROR", "服务暂时无法完成此操作"
        )
    response.headers["X-Request-ID"] = request.state.request_id
    logger.info(
        "request_id=%s method=%s path=%s status=%s elapsed_ms=%.1f",
        request.state.request_id,
        request.method,
        request.url.path,
        response.status_code,
        (time.perf_counter() - start) * 1000,
    )
    return response


@app.exception_handler(DomainError)
async def domain_error(request: Request, error: DomainError):
    return error_response(
        request, error.status, error.code, error.message, error.details
    )


@app.exception_handler(RequestValidationError)
@app.exception_handler(ValidationError)
async def validation_error(request: Request, error):
    details = [
        {
            "field": ".".join(str(part) for part in item["loc"]),
            "message": item["msg"],
            "type": item["type"],
        }
        for item in error.errors()
    ]
    return error_response(request, 422, "VALIDATION_ERROR", "请检查输入内容", details)


@app.exception_handler(IntegrityError)
async def integrity_error(request: Request, error: IntegrityError):
    code = getattr(error.orig, "sqlstate", "")
    if code == "23505":
        return error_response(request, 409, "DUPLICATE_RESOURCE", "相同的记录已存在")
    if code == "23503":
        return error_response(
            request, 409, "RESOURCE_IN_USE", "关联记录发生变化，请刷新后重试"
        )
    return error_response(request, 422, "VALIDATION_ERROR", "数据违反完整性约束")


@app.exception_handler(DBAPIError)
async def database_error(request: Request, error: DBAPIError):
    logger.exception(
        "request_id=%s database operation failed", request.state.request_id
    )
    timeout = getattr(error.orig, "sqlstate", "") == "57014"
    return error_response(
        request,
        503,
        "QUERY_TIMEOUT" if timeout else "DATABASE_UNAVAILABLE",
        "数据库暂时无法完成查询",
    )


@app.exception_handler(HTTPException)
async def http_error(request: Request, error: HTTPException):
    return error_response(
        request,
        error.status_code,
        "RESOURCE_NOT_FOUND" if error.status_code == 404 else "HTTP_ERROR",
        str(error.detail),
    )
