import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";

import { JobsService } from "./jobs.service";
import { CreateJobDto } from "./dto/create-job.dto";
import { CreateBatchDto } from "./dto/create-batch.dto";
import { StartRuntimeDto } from "./dto/start-runtime.dto";

@Controller()
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get("jobs")
  async listJobs(@Query("status") status?: string, @Query("limit") limit?: string): Promise<any[]> {
    return this.jobs.listJobs({
      status,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post("jobs")
  async createJob(@Body() body: CreateJobDto): Promise<any> {
    return this.jobs.createJob(body);
  }

  @Get("jobs/:id")
  async getJob(@Param("id") id: string): Promise<any> {
    return this.jobs.getJob(id);
  }

  @Post("jobs/stop")
  async stopJobs(): Promise<{ stoppedRuns: number; stoppedJobs: number }> {
    return this.jobs.stopActiveJobs();
  }

  @Post("runtime/start")
  async startRuntime(@Body() body: StartRuntimeDto): Promise<{
    ok: boolean;
    batch: any;
    worker: { concurrency: number; intervalMs: number };
    activeJobs: any[];
    reachedActive: boolean;
  }> {
    return this.jobs.startRuntime(body);
  }

  @Post("runtime/stop")
  async stopRuntime(): Promise<{
    ok: boolean;
    stoppedRuns: number;
    stoppedJobs: number;
    activeJobs: any[];
    worker: { concurrency: number; intervalMs: number };
    reachedIdle: boolean;
  }> {
    return this.jobs.stopRuntime();
  }

  @Post("jobs/:id/requeue")
  async requeueJob(@Param("id") id: string): Promise<any> {
    const job = await this.jobs.requeueJob(id);
    if (!job) {
      return { error: "job not found" };
    }
    return job;
  }

  @Get("batches")
  async listBatches(): Promise<any[]> {
    return this.jobs.listBatches();
  }

  @Post("batches")
  async createBatch(@Body() body: CreateBatchDto): Promise<any> {
    return this.jobs.createBatch({
      name: body.name,
      mode: body.mode,
      count: body.count,
      payload: body.payload as any,
    });
  }

  @Get("batches/:id")
  async getBatch(@Param("id") id: string): Promise<any> {
    return this.jobs.getBatch(id);
  }
}
