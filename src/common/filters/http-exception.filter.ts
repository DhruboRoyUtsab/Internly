import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let error = 'Internal Server Error';
    let message: string | string[] = 'An unexpected error occurred. Please try again later.';

    // Check PostgreSQL duplicate key error (code 23505)
    if (exception && typeof exception === 'object' && 'code' in exception && (exception as any).code === '23505') {
      status = HttpStatus.CONFLICT;
      error = 'Conflict';
      message = 'A duplicate record already exists with the supplied unique key.';
    } else if (exception instanceof HttpException) {
      status = exception.getStatus();
      // e.g. 401 -> "Unauthorized"; used when the exception carries no `error` label.
      const statusName = HttpStatus[status] as string | undefined;
      error = statusName
        ? statusName.toLowerCase().split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ')
        : 'Error';
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        message = (res as any).message || exception.message;
        error = (res as any).error || error;
      }
    } else if (exception instanceof Error) {
      this.logger.error(`Unhandled error: ${exception.message}`, exception.stack);
    }

    response.status(status).json({
      success: false,
      statusCode: status,
      error,
      message,
      path: request.url,
      timestamp: new Date().toISOString(),
    });
  }
}
