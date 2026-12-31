/**
 * VXFramework
 *
 * Copyright (c) 2025-2026 Stéphane VAXELAIRE <svax974@gmail.com>
 * SPDX-License-Identifier: MIT
 *
 * Licensed under the MIT License. See LICENSE in the project root.
 */

import { Body, Controller, Get, Param, Put, Req, UseInterceptors } from '@nestjs/common';
import { ApiBadRequestResponse, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { FunctionalException } from '../exceptions/FunctionalException';
import { ModuleConfigService } from '../services/ModuleConfigService';
import { ModuleConfigSchema, ModuleConfigWithValues } from '../types/ModuleConfigSchema';
import { AdminOnlyInterceptor } from '../interceptors/AdminOnlyInterceptor';
import { RejectApiTokenInterceptor } from '../interceptors/RejectApiTokenInterceptor';

@ApiTags('module-config')
@UseInterceptors(AdminOnlyInterceptor)
@Controller()
export class ModuleConfigController {
  constructor(private readonly moduleConfigService: ModuleConfigService) {}

  @ApiOkResponse({
    description: 'All module configuration schemas',
  })
  @Get('/api/v1/admin/module-configs/schemas')
  getSchemas(): ModuleConfigSchema[] {
    return this.moduleConfigService.getAllSchemas();
  }

  @ApiOkResponse({
    description: 'All module configurations with current values',
  })
  @Get('/api/v1/admin/module-configs')
  async getAllWithValues(): Promise<ModuleConfigWithValues[]> {
    return this.moduleConfigService.getAllModuleConfigsWithValues();
  }

  @ApiOkResponse({
    description: 'Module configuration with current values',
  })
  @ApiBadRequestResponse({
    description: 'Module not found',
    type: FunctionalException,
  })
  @Get('/api/v1/admin/module-configs/:moduleId')
  async getModuleConfig(@Param('moduleId') moduleId: string): Promise<ModuleConfigWithValues> {
    const config = await this.moduleConfigService.getModuleConfigWithValues(moduleId);
    if (!config) {
      throw new FunctionalException('MCC', `Module '${moduleId}' not found`);
    }
    return config;
  }

  @ApiOkResponse({
    description: 'Decrypted value of a single secret field that declared `revealable: true`',
  })
  @ApiBadRequestResponse({
    description: 'Module not found, field is not a secret field, or the secret is write-only (not `revealable`)',
    type: FunctionalException,
  })
  @UseInterceptors(RejectApiTokenInterceptor)
  @Get('/api/v1/admin/module-configs/:moduleId/secret/:key')
  async getSecretValue(
    @Param('moduleId') moduleId: string,
    @Param('key') key: string,
  ): Promise<{ value: string }> {
    const value = this.moduleConfigService.getRevealableSecretValue(moduleId, key);
    if (value === null) {
      throw new FunctionalException('MCC', `Secret field '${key}' not found or not revealable for module '${moduleId}'`);
    }
    return { value };
  }

  @ApiOkResponse({
    description: 'Module configuration updated',
  })
  @ApiBadRequestResponse({
    description: 'Module not found or invalid values',
    type: FunctionalException,
  })
  @UseInterceptors(RejectApiTokenInterceptor)
  @Put('/api/v1/admin/module-configs/:moduleId')
  async updateModuleConfig(
    @Param('moduleId') moduleId: string,
    @Body() values: Record<string, any>,
    @Req() request: unknown,
  ): Promise<ModuleConfigWithValues> {
    const config = await this.moduleConfigService.updateModuleConfig(moduleId, values, request ?? null);
    if (!config) {
      throw new FunctionalException('MCC', `Module '${moduleId}' not found`);
    }
    return config;
  }
}
