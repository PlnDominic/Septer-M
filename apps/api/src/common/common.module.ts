import { Global, Module } from '@nestjs/common';
import { HttpService } from './http.service';
import { RateLimiter } from './rate-limiter';

@Global()
@Module({ providers: [HttpService, RateLimiter], exports: [HttpService, RateLimiter] })
export class CommonModule {}
