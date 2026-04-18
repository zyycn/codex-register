import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";

import type { JobPayload } from "../automation/automation.types";
import type { ApiJobRecord } from "./jobs.service";
import { JobsService } from "./jobs.service";
import { CreateJobDto } from "./dto/create-job.dto";
import { CreateBatchDto } from "./dto/create-batch.dto";
import { StartRuntimeDto } from "./dto/start-runtime.dto";

@Controller()
export class JobsController {
  constructor(private readonly jobs: JobsService) {}

  @Get("jobs")
  async listJobs(@Query("status") status?: string, @Query("limit") limit?: string): Promise<ApiJobRecord[]> {
    return this.jobs.listJobs({
      status,
      limit: limit ? Number(limit) : undefined,
    });
  }

  @Post("jobs")
  async createJob(@Body() body: CreateJobDto): Promise<ApiJobRecord | null> {
    return this.jobs.createJob(body);
  }

  @Get("jobs/:id")
  async getJob(@Param("id") id: string): Promise<ApiJobRecord | null> {
    return this.jobs.getJob(id);
  }

  @Post("jobs/stop")
  async stopJobs(): Promise<{ stoppedRuns: number; stoppedJobs: number }> {
    return this.jobs.stopActiveJobs();
  }

  @Post("runtime/start")
  async startRuntime(@Body() body: StartRuntimeDto): Promise<Awaited<ReturnType<JobsService["startRuntime"]>>> {
    return this.jobs.startRuntime(body);
  }

  @Post("runtime/stop")
  async stopRuntime(): Promise<Awaited<ReturnType<JobsService["stopRuntime"]>>> {
    return this.jobs.stopRuntime();
  }

  @Post("jobs/:id/requeue")
  async requeueJob(@Param("id") id: string): Promise<ApiJobRecord | { error: string }> {
    const job = await this.jobs.requeueJob(id);
    if (!job) {
      return { error: "job not found" };
    }
    return job;
  }

  @Get("batches")
  async listBatches(): Promise<Awaited<ReturnType<JobsService["listBatches"]>>> {
    return this.jobs.listBatches();
  }

  @Post("batches")
  async createBatch(@Body() body: CreateBatchDto): Promise<Awaited<ReturnType<JobsService["createBatch"]>>> {
    return this.jobs.createBatch({
      name: body.name,
      mode: body.mode,
      count: body.count,
      payload: body.payload as JobPayload,
    });
  }

  @Get("batches/:id")
  async getBatch(@Param("id") id: string): Promise<Awaited<ReturnType<JobsService["getBatch"]>>> {
    return this.jobs.getBatch(id);
  }
}
