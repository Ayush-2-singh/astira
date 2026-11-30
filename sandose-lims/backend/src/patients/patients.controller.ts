import { Controller, Get, Post, Param, Body, Query, UseGuards } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { RolesGuard } from '../common/guards/roles.guard';
import { Roles } from '../common/decorators/roles.decorator';
import { PatientsService } from './patients.service';

class RegisterPatientDto {
  @IsString() @Length(2, 120) name: string;
  @IsInt() @Min(0) @Max(120) age: number;
  @IsString() gender: 'Male' | 'Female' | 'Other';
  @IsString() @Length(10, 15) phone: string;
  @IsOptional() @IsString() abhaId?: string;
  @IsOptional() @IsString() address?: string;
  @IsString() centreId: string;
}

@Controller('patients')
@UseGuards(JwtAuthGuard, RolesGuard)
export class PatientsController {
  constructor(private svc: PatientsService) {}

  @Post()
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'RECEPTIONIST')
  register(@Body() dto: RegisterPatientDto) {
    return this.svc.register(dto);
  }

  @Get('search')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'RECEPTIONIST', 'LAB_TECHNICIAN', 'BILLING_EXECUTIVE')
  search(@Query('q') q: string) {
    return this.svc.search(q ?? '');
  }

  @Get(':patientNo')
  @Roles('SUPER_ADMIN', 'CENTRE_ADMIN', 'RECEPTIONIST', 'LAB_TECHNICIAN', 'BILLING_EXECUTIVE', 'VIEWER')
  findOne(@Param('patientNo') patientNo: string) {
    return this.svc.findOne(patientNo);
  }
}
