import {
  AssignmentState,
  ApprovalStatus,
  AssetStatus,
  DepartmentType,
  IncidentStatus,
  Priority,
  RequestStatus,
  Role,
} from '@prisma/client';
import type { PrismaClient } from '@prisma/client';
import { requireExistingSuperAdmin } from './operation-safety.js';

export const departmentData = [
  { name: 'Computer Science', code: 'CS', type: DepartmentType.ACADEMIC },
  { name: 'Information Technology', code: 'IT', type: DepartmentType.IT },
  { name: 'Electronics', code: 'ECE', type: DepartmentType.ACADEMIC },
  { name: 'Mechanical', code: 'ME', type: DepartmentType.ACADEMIC },
  {
    name: 'Administration',
    code: 'ADMIN',
    type: DepartmentType.ADMINISTRATIVE,
  },
] as const;

export const teamNames = [
  'Network Operations',
  'Hardware Support',
  'Software Support',
  'Infrastructure Support',
] as const;

export const categoryData = [
  { name: 'Network', team: 'Network Operations' },
  { name: 'Hardware', team: 'Hardware Support' },
  { name: 'Software', team: 'Software Support' },
  { name: 'Infrastructure', team: 'Infrastructure Support' },
  { name: 'Account', team: 'Software Support' },
] as const;

export const demoUsers = [
  {
    email: 'admin@unidesk.edu',
    institutionalId: 'EMP000002',
    firstName: 'Alex',
    lastName: 'Kim',
    role: Role.ADMINISTRATOR,
    departmentCode: 'ADMIN',
  },
  {
    email: 'admin2@unidesk.edu',
    institutionalId: 'EMP000003',
    firstName: 'Priya',
    lastName: 'Shah',
    role: Role.ADMINISTRATOR,
    departmentCode: 'ADMIN',
  },
  ...[
    ['Noah', 'Reed'],
    ['Maya', 'Chen'],
    ['Liam', 'Patel'],
    ['Zoe', 'Kim'],
    ['Eli', 'Stone'],
  ].map(([firstName, lastName], index) => ({
    email: `tech${index + 1}@unidesk.edu`,
    institutionalId: `EMP${String(101 + index).padStart(6, '0')}`,
    firstName,
    lastName,
    role: Role.TECHNICIAN,
    departmentCode: 'IT',
  })),
  ...Array.from({ length: 10 }, (_, index) => ({
    email: `faculty${index + 1}@unidesk.edu`,
    institutionalId: `EMP${String(201 + index).padStart(6, '0')}`,
    firstName: 'Faculty',
    lastName: `${index + 1}`,
    role: Role.FACULTY,
    departmentCode: departmentData[index % 4].code,
  })),
  ...Array.from({ length: 30 }, (_, index) => ({
    email: `student${index + 1}@unidesk.edu`,
    institutionalId: `STU${String(index + 1).padStart(6, '0')}`,
    firstName: 'Student',
    lastName: `${index + 1}`,
    role: Role.STUDENT,
    departmentCode: departmentData[index % 4].code,
  })),
] satisfies Array<{
  email: string;
  institutionalId: string;
  firstName: string;
  lastName: string;
  role: Exclude<Role, 'SUPER_ADMIN'>;
  departmentCode: string;
}>;

export const technicianTeamAssignments = [
  { email: 'tech1@unidesk.edu', team: 'Network Operations', isLead: true },
  { email: 'tech2@unidesk.edu', team: 'Hardware Support', isLead: true },
  { email: 'tech3@unidesk.edu', team: 'Software Support', isLead: true },
  { email: 'tech4@unidesk.edu', team: 'Infrastructure Support', isLead: true },
  { email: 'tech5@unidesk.edu', team: 'Infrastructure Support', isLead: false },
] as const;

const assetCategoryNames = [
  'Laptops',
  'Desktops',
  'Monitors',
  'Projectors',
  'Printers',
  'Network Equipment',
] as const;

const assetNames = [
  'Laptop',
  'Desktop',
  'Monitor',
  'Projector',
  'Printer',
  'Network switch',
] as const;

const catalogData = [
  {
    name: 'Wi-Fi troubleshooting',
    category: 'Support',
    requiresApproval: false,
  },
  {
    name: 'Software installation',
    category: 'Software',
    requiresApproval: false,
  },
  { name: 'Laptop loan', category: 'Equipment', requiresApproval: true },
  { name: 'Projector request', category: 'Equipment', requiresApproval: true },
  {
    name: 'Network port activation',
    category: 'Network',
    requiresApproval: true,
  },
  { name: 'Account recovery', category: 'Account', requiresApproval: false },
] as const;

const slaData = [
  { priority: Priority.LOW, responseMinutes: 240, resolutionMinutes: 1440 },
  { priority: Priority.MEDIUM, responseMinutes: 120, resolutionMinutes: 960 },
  { priority: Priority.HIGH, responseMinutes: 60, resolutionMinutes: 480 },
  { priority: Priority.CRITICAL, responseMinutes: 30, resolutionMinutes: 240 },
] as const;

const incidentStatuses = [
  IncidentStatus.NEW,
  IncidentStatus.ACCEPTED,
  IncidentStatus.IN_PROGRESS,
  IncidentStatus.PENDING,
  IncidentStatus.RESOLVED,
  IncidentStatus.CLOSED,
] as const;

const incidentPriorities = [
  Priority.LOW,
  Priority.MEDIUM,
  Priority.HIGH,
  Priority.CRITICAL,
] as const;

const requestStatuses = [
  RequestStatus.SUBMITTED,
  RequestStatus.APPROVED,
  RequestStatus.REJECTED,
  RequestStatus.FULFILLED,
  RequestStatus.IN_PROGRESS,
  RequestStatus.CANCELLED,
] as const;

export function validateSeedFixtures() {
  const departmentCodes = new Set<string>(departmentData.map(({ code }) => code));
  const teamNameSet = new Set<string>(teamNames);
  const demoUsersByEmail = new Map(demoUsers.map((user) => [user.email, user]));
  const emails = new Set<string>();
  const institutionalIds = new Set<string>();

  for (const user of demoUsers) {
    if (!departmentCodes.has(user.departmentCode)) {
      throw new Error(`Unknown department ${user.departmentCode} in demo user ${user.email}.`);
    }
    if (emails.has(user.email) || institutionalIds.has(user.institutionalId)) {
      throw new Error(`Duplicate demo user email or institutional ID for ${user.email}.`);
    }
    emails.add(user.email);
    institutionalIds.add(user.institutionalId);
  }

  for (const category of categoryData) {
    if (!teamNameSet.has(category.team)) {
      throw new Error(`Unknown support team ${category.team} in category ${category.name}.`);
    }
  }

  for (const assignment of technicianTeamAssignments) {
    const user = demoUsersByEmail.get(assignment.email);
    if (!user || user.role !== Role.TECHNICIAN) {
      throw new Error(`Team assignment references unknown technician ${assignment.email}.`);
    }
    if (!teamNameSet.has(assignment.team)) {
      throw new Error(`Team assignment references unknown support team ${assignment.team}.`);
    }
  }
}

export function assertExistingDemoUserMatches(
  existing: {
    institutionalId: string | null;
    role: Role;
    firstName: string;
    lastName: string;
    departmentId: string | null;
  },
  expected: (typeof demoUsers)[number],
  expectedDepartmentId: string,
) {
  if (
    existing.institutionalId !== expected.institutionalId ||
    existing.role !== expected.role ||
    existing.firstName !== expected.firstName ||
    existing.lastName !== expected.lastName ||
    existing.departmentId !== expectedDepartmentId
  ) {
    throw new Error(
      `Seed account ${expected.email} conflicts with an existing non-demo account. No account was changed.`,
    );
  }
}

export async function saveDemoUser(
  prisma: Pick<PrismaClient, 'user'>,
  user: (typeof demoUsers)[number],
  department: { id: string },
  passwordHash: string,
) {
  const existing = await prisma.user.findUnique({
    where: { email: user.email },
    select: {
      id: true,
      departmentId: true,
      institutionalId: true,
      role: true,
      firstName: true,
      lastName: true,
    },
  });
  if (existing) {
    assertExistingDemoUserMatches(existing, user, department.id);
    return {
      id: existing.id,
      departmentId: existing.departmentId,
      institutionalId: existing.institutionalId,
      role: existing.role,
    };
  }

  const institutionalIdOwner = await prisma.user.findUnique({
    where: { institutionalId: user.institutionalId },
    select: { id: true },
  });
  if (institutionalIdOwner) {
    throw new Error(
      `Institutional ID for seed account ${user.email} is already in use. No account was changed.`,
    );
  }
  return prisma.user.create({
    data: {
      email: user.email,
      institutionalId: user.institutionalId,
      passwordHash,
      firstName: user.firstName,
      lastName: user.lastName,
      role: user.role,
      departmentId: department.id,
    },
    select: {
      id: true,
      departmentId: true,
      institutionalId: true,
      role: true,
    },
  });
}

export async function seedDemoData(prisma: PrismaClient, passwordHash: string) {
  validateSeedFixtures();
  const superAdmin = await requireExistingSuperAdmin(
    (args) => prisma.user.findFirst(args),
  );
  const departments = new Map<string, { id: string }>();
  for (const department of departmentData) {
    const saved = await prisma.department.upsert({
      where: { code: department.code },
      create: department,
      update: { name: department.name, type: department.type },
      select: { id: true },
    });
    departments.set(department.code, saved);
  }

  const teams = new Map<string, { id: string }>();
  for (const name of teamNames) {
    const saved = await prisma.supportTeam.upsert({
      where: { name },
      create: { name, description: `${name} campus support team` },
      update: { description: `${name} campus support team` },
      select: { id: true },
    });
    teams.set(name, saved);
  }

  const users = new Map<
    string,
    {
      id: string;
      departmentId: string | null;
      institutionalId: string;
      role: Role;
    }
  >();
  for (const user of demoUsers) {
    const department = departments.get(user.departmentCode);
    if (!department)
      throw new Error(`Missing seeded department ${user.departmentCode}`);
    const saved = await saveDemoUser(prisma, user, department, passwordHash);
    const { departmentId, institutionalId } = saved;
    if (!departmentId)
      throw new Error(`Seed account ${user.email} has no department`);
    if (!institutionalId)
      throw new Error(`Seed account ${user.email} has no institutional ID`);
    users.set(user.email, {
      id: saved.id,
      departmentId,
      institutionalId,
      role: saved.role,
    });
  }

  const techniciansByTeam = new Map<string, Array<{ id: string }>>();
  for (const assignment of technicianTeamAssignments) {
    const team = teams.get(assignment.team);
    const technician = users.get(assignment.email);
    if (!team)
      throw new Error(`Missing seeded team ${assignment.team}`);
    if (!technician)
      throw new Error(`Missing seeded technician ${assignment.email}`);

    await prisma.supportTeamMember.upsert({
      where: { teamId_userId: { teamId: team.id, userId: technician.id } },
      create: {
        teamId: team.id,
        userId: technician.id,
        role: assignment.isLead ? 'LEAD' : 'MEMBER',
        isActive: true,
      },
      update: { role: assignment.isLead ? 'LEAD' : 'MEMBER', isActive: true },
    });
    if (assignment.isLead) {
      await prisma.supportTeam.update({
        where: { id: team.id },
        data: { leadId: technician.id },
      });
    }
    const members = techniciansByTeam.get(assignment.team) ?? [];
    members.push({ id: technician.id });
    techniciansByTeam.set(assignment.team, members);
  }

  const categories = new Map<string, { id: string }>();
  for (const category of categoryData) {
    const team = teams.get(category.team);
    if (!team) throw new Error(`Missing support team ${category.team}`);
    const saved = await prisma.incidentCategory.upsert({
      where: { name: category.name },
      create: {
        name: category.name,
        description: `${category.name} incidents`,
        defaultTeamId: team.id,
      },
      update: {
        description: `${category.name} incidents`,
        defaultTeamId: team.id,
      },
      select: { id: true },
    });
    categories.set(category.name, saved);
  }

  const policies = new Map<
    Priority,
    { id: string; responseMinutes: number; resolutionMinutes: number }
  >();
  for (const policy of slaData) {
    const name = `${policy.priority} priority SLA`;
    const saved = await prisma.sLAPolicy.upsert({
      where: { name },
      create: { name, ...policy, active: true },
      update: { ...policy, active: true },
      select: { id: true, responseMinutes: true, resolutionMinutes: true },
    });
    policies.set(policy.priority, saved);
  }

  const catalogItems = new Map<
    string,
    { id: string; requiresApproval: boolean }
  >();
  for (const item of catalogData) {
    const existing = await prisma.serviceCatalogItem.findFirst({
      where: { name: item.name },
      select: { id: true },
    });
    const saved = existing
      ? await prisma.serviceCatalogItem.update({
          where: { id: existing.id },
          data: { ...item, active: true },
          select: { id: true, requiresApproval: true },
        })
      : await prisma.serviceCatalogItem.create({
          data: { ...item, active: true },
          select: { id: true, requiresApproval: true },
        });
    catalogItems.set(item.name, saved);
  }

  const studentUsers = Array.from({ length: 30 }, (_, index) => {
    const student = users.get(`student${index + 1}@unidesk.edu`);
    if (!student) throw new Error(`Missing seeded student ${index + 1}`);
    return student;
  });
  const facultyUsers = Array.from({ length: 10 }, (_, index) => {
    const faculty = users.get(`faculty${index + 1}@unidesk.edu`);
    if (!faculty) throw new Error(`Missing seeded faculty ${index + 1}`);
    return faculty;
  });
  const demoAdministrator = users.get('admin@unidesk.edu');
  if (!demoAdministrator) throw new Error('Missing seeded administrator.');

  const incidentRecords = [];
  for (let index = 0; index < 24; index += 1) {
    const categoryDataItem = categoryData[index % categoryData.length];
    const category = categories.get(categoryDataItem.name);
    const team = teams.get(categoryDataItem.team);
    const teamMembers = techniciansByTeam.get(categoryDataItem.team) ?? [];
    const member = teamMembers.length
      ? teamMembers[index % teamMembers.length]
      : undefined;
    const reporter = studentUsers[index % studentUsers.length];
    const submittedBy =
      index === 23 ? users.get('admin@unidesk.edu') : reporter;
    const priority = incidentPriorities[index % incidentPriorities.length];
    const status = incidentStatuses[index % incidentStatuses.length];
    const policy = policies.get(priority);
    if (!category || !team || !member || !submittedBy || !policy) {
      throw new Error(`Missing incident seed relation for record ${index + 1}`);
    }

    const number = `INC-2026-${String(index + 1).padStart(5, '0')}`;
    const title =
      index === 0
        ? 'Unable to connect to campus Wi-Fi'
        : [
            'Classroom projector is not detected',
            'Engineering lab workstation is unresponsive',
            'Staff cannot access shared drive',
            'Campus network port is inactive',
            'Account multi-factor verification issue',
          ][index % 5];
    const resolution =
      status === IncidentStatus.RESOLVED || status === IncidentStatus.CLOSED
        ? 'Service restored and verified with the reporter.'
        : null;
    const saved = await prisma.incident.upsert({
      where: { number },
      create: {
        number,
        title,
        description: `Reported disruption affecting ${categoryDataItem.name.toLowerCase()} services on campus.`,
        status,
        priority,
        impact: (index % 4) + 1,
        urgency: ((index + 1) % 4) + 1,
        categoryId: category.id,
        requesterId: reporter.id,
        submittedById: submittedBy.id,
        reporterInstitutionalId: reporter.institutionalId,
        reporterDepartmentId: reporter.departmentId,
        reporterRole: reporter.role,
        departmentId: reporter.departmentId,
        teamId: team.id,
        assigneeId: member.id,
        resolution,
        resolvedAt: resolution ? new Date() : null,
      },
      update: {
        title,
        description: `Reported disruption affecting ${categoryDataItem.name.toLowerCase()} services on campus.`,
        status,
        priority,
        impact: (index % 4) + 1,
        urgency: ((index + 1) % 4) + 1,
        categoryId: category.id,
        requesterId: reporter.id,
        submittedById: submittedBy.id,
        reporterInstitutionalId: reporter.institutionalId,
        reporterDepartmentId: reporter.departmentId,
        reporterRole: reporter.role,
        departmentId: reporter.departmentId,
        teamId: team.id,
        assigneeId: member.id,
        resolution,
        resolvedAt: resolution ? new Date() : null,
      },
      select: {
        id: true,
        number: true,
        createdAt: true,
        requesterId: true,
        assigneeId: true,
        priority: true,
        status: true,
      },
    });
    incidentRecords.push({ ...saved, policy });

    const rejectionScenario =
      index % 8 === 3 && teamMembers.length > 1;
    const rejectedMember = rejectionScenario
      ? teamMembers.find(({ id }) => id !== member.id)
      : undefined;
    const assignmentHistoryRows = [
      ...(rejectedMember
        ? [
            {
              assigneeId: rejectedMember.id,
              state: AssignmentState.ASSIGNED,
              actorId: demoAdministrator.id,
              assignedAt: saved.createdAt,
              respondedAt: null,
              rejectionReason: null,
              reason: 'Initial team assignment',
              previousAssigneeId: null,
              previousTeamId: null,
            },
            {
              assigneeId: rejectedMember.id,
              state: AssignmentState.REJECTED,
              actorId: rejectedMember.id,
              assignedAt: saved.createdAt,
              respondedAt: saved.createdAt,
              rejectionReason: 'Technician unavailable for this request.',
              reason: null,
              previousAssigneeId: null,
              previousTeamId: null,
            },
            {
              assigneeId: member.id,
              state: AssignmentState.REASSIGNED,
              actorId: demoAdministrator.id,
              assignedAt: saved.createdAt,
              respondedAt: null,
              rejectionReason: null,
              reason: 'Reassigned after rejection',
              previousAssigneeId: rejectedMember.id,
              previousTeamId: team.id,
            },
          ]
        : [
            {
              assigneeId: member.id,
              state: AssignmentState.ASSIGNED,
              actorId: demoAdministrator.id,
              assignedAt: saved.createdAt,
              respondedAt: null,
              rejectionReason: null,
              reason: 'Initial team assignment',
              previousAssigneeId: null,
              previousTeamId: null,
            },
          ]),
      ...(status !== IncidentStatus.NEW
        ? [
            {
              assigneeId: member.id,
              state: AssignmentState.ACCEPTED,
              actorId: member.id,
              assignedAt: saved.createdAt,
              respondedAt: saved.createdAt,
              rejectionReason: null,
              reason: null,
              previousAssigneeId: rejectedMember?.id ?? null,
              previousTeamId: rejectedMember ? team.id : null,
            },
          ]
        : []),
    ];
    for (const history of assignmentHistoryRows) {
      const exists = await prisma.incidentAssignmentHistory.findFirst({
        where: {
          incidentId: saved.id,
          assigneeId: history.assigneeId,
          state: history.state,
          teamId: team.id,
          rejectionReason: history.rejectionReason,
        },
        select: { id: true },
      });
      if (!exists) {
        await prisma.incidentAssignmentHistory.create({
          data: { incidentId: saved.id, teamId: team.id, ...history },
        });
      }
    }

    const historyRows = [
      {
        actorId: submittedBy.id,
        action: 'CREATED',
        details: `Incident reported by ${reporter.role.toLowerCase()} ${reporter.id === submittedBy.id ? 'for themselves' : 'on behalf of the reporter'}.`,
      },
      {
        actorId: member.id,
        action: 'ASSIGNED',
        details: `Assigned to ${categoryDataItem.team}.`,
      },
    ];
    if (status !== IncidentStatus.NEW) {
      historyRows.push({
        actorId: member.id,
        action: `STATUS_${status}`,
        details:
          resolution ??
          `Incident is ${status.toLowerCase().replaceAll('_', ' ')}.`,
      });
    }
    for (const activity of historyRows) {
      const exists = await prisma.incidentActivity.findFirst({
        where: {
          incidentId: saved.id,
          actorId: activity.actorId,
          action: activity.action,
          details: activity.details,
        },
        select: { id: true },
      });
      if (!exists) {
        await prisma.incidentActivity.create({
          data: { incidentId: saved.id, ...activity },
        });
      }
    }

    const commentBody =
      status === IncidentStatus.RESOLVED || status === IncidentStatus.CLOSED
        ? (resolution ?? 'Service restored and verified with the reporter.')
        : 'We are investigating this report and will share an update here.';
    const commentExists = await prisma.incidentComment.findFirst({
      where: {
        incidentId: saved.id,
        authorId: member.id,
        body: commentBody,
        isInternal: false,
      },
      select: { id: true },
    });
    if (!commentExists) {
      await prisma.incidentComment.create({
        data: {
          incidentId: saved.id,
          authorId: member.id,
          body: commentBody,
          isInternal: false,
        },
      });
    }

    const responseDueAt = new Date(
      saved.createdAt.getTime() + policy.responseMinutes * 60_000,
    );
    const resolutionDueAt = new Date(
      saved.createdAt.getTime() + policy.resolutionMinutes * 60_000,
    );
    const isResponded = status !== IncidentStatus.NEW;
    const isResolved =
      status === IncidentStatus.RESOLVED || status === IncidentStatus.CLOSED;
    await prisma.sLATracking.upsert({
      where: { incidentId: saved.id },
      create: {
        incidentId: saved.id,
        policyId: policy.id,
        responseDueAt,
        resolutionDueAt,
        respondedAt: isResponded ? responseDueAt : null,
        breached: !isResolved && resolutionDueAt.getTime() < Date.now(),
      },
      update: {
        policyId: policy.id,
        responseDueAt,
        resolutionDueAt,
        respondedAt: isResponded ? responseDueAt : null,
        breached: !isResolved && resolutionDueAt.getTime() < Date.now(),
      },
    });

    const notificationTitle = `Incident ${saved.number} assigned`;
    const notificationBody = `You are assigned to: ${title}`;
    const notificationExists = await prisma.notification.findFirst({
      where: {
        userId: member.id,
        title: notificationTitle,
        body: notificationBody,
      },
      select: { id: true },
    });
    if (!notificationExists) {
      await prisma.notification.create({
        data: {
          userId: member.id,
          title: notificationTitle,
          body: notificationBody,
          link: `/?view=Incidents&incidentId=${encodeURIComponent(saved.id)}`,
        },
      });
    }
  }

  for (const name of assetCategoryNames) {
    await prisma.assetCategory.upsert({
      where: { name },
      create: { name },
      update: {},
    });
  }

  const assetCategoryIds = new Map<string, { id: string }>();
  for (const name of assetCategoryNames) {
    const category = await prisma.assetCategory.findUnique({
      where: { name },
      select: { id: true },
    });
    if (!category) throw new Error(`Missing asset category ${name}`);
    assetCategoryIds.set(name, category);
  }

  for (let index = 1; index <= 40; index += 1) {
    const categoryName = assetCategoryNames[index % assetCategoryNames.length];
    const category = assetCategoryIds.get(categoryName);
    if (!category) throw new Error(`Missing asset category ${categoryName}`);
    const assetTag = `UD-${String(index).padStart(5, '0')}`;
    const assigned = index % 5 === 0;
    const purchaseDate = new Date(Date.UTC(new Date().getUTCFullYear() - (index % 5), 0, 1));
    const warrantyEnd = new Date(Date.UTC(purchaseDate.getUTCFullYear() + 3, 0, 1));
    const asset = await prisma.asset.upsert({
      where: { assetTag },
      create: {
        assetTag,
        name: `${assetNames[index % assetNames.length]} ${index}`,
        categoryId: category.id,
        serialNumber: `SN-${10000 + index}`,
        status: assigned
          ? AssetStatus.ASSIGNED
          : index % 11 === 0
            ? AssetStatus.MAINTENANCE
            : AssetStatus.AVAILABLE,
        location: index % 2 ? 'Science Building' : 'Central Library',
        purchaseDate,
        warrantyEnd,
      },
      update: {
        name: `${assetNames[index % assetNames.length]} ${index}`,
        categoryId: category.id,
        serialNumber: `SN-${10000 + index}`,
        status: assigned
          ? AssetStatus.ASSIGNED
          : index % 11 === 0
            ? AssetStatus.MAINTENANCE
            : AssetStatus.AVAILABLE,
        location: index % 2 ? 'Science Building' : 'Central Library',
        purchaseDate,
        warrantyEnd,
      },
      select: { id: true, assetTag: true },
    });

    if (assigned) {
      const assignee = studentUsers[index % studentUsers.length];
      const activeAssignments = await prisma.assetAssignment.findMany({
        where: { assetId: asset.id, returnedAt: null },
        select: { id: true, assigneeId: true },
      });
      const retainedAssignment = activeAssignments.find(
        ({ assigneeId }) => assigneeId === assignee.id,
      );
      for (const assignment of activeAssignments) {
        if (assignment.id !== retainedAssignment?.id) {
          await prisma.assetAssignment.update({
            where: { id: assignment.id },
            data: { returnedAt: new Date() },
          });
        }
      }
      if (!retainedAssignment) {
        await prisma.assetAssignment.create({
          data: {
            assetId: asset.id,
            assigneeId: assignee.id,
            notes: 'UniDesk demo seed assignment',
          },
        });
      }

      const historyDetails = `Asset ${asset.assetTag} assigned to a student.`;
      const historyExists = await prisma.assetHistory.findFirst({
        where: {
          assetId: asset.id,
          action: 'ASSIGNED',
          details: historyDetails,
        },
        select: { id: true },
      });
      if (!historyExists) {
        await prisma.assetHistory.create({
          data: {
            assetId: asset.id,
            action: 'ASSIGNED',
            details: historyDetails,
          },
        });
      }
    } else {
      await prisma.assetAssignment.updateMany({
        where: { assetId: asset.id, returnedAt: null },
        data: { returnedAt: new Date() },
      });
      if (index % 7 === 1) {
        const assignee = studentUsers[index % studentUsers.length];
        const notes = 'UniDesk demo seed returned assignment';
        const existingReturn = await prisma.assetAssignment.findFirst({
          where: { assetId: asset.id, assigneeId: assignee.id, notes, returnedAt: { not: null } },
          select: { id: true },
        });
        if (!existingReturn) {
          const returnedAt = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
          await prisma.assetAssignment.create({
            data: {
              assetId: asset.id,
              assigneeId: assignee.id,
              notes,
              assignedAt: new Date(returnedAt.getTime() - 14 * 24 * 60 * 60 * 1000),
              returnedAt,
            },
          });
        }
        for (const action of ['ASSIGNED', 'RETURNED']) {
          const details = `Asset ${asset.assetTag} ${action === 'ASSIGNED' ? 'assigned to' : 'returned by'} a student.`;
          const history = await prisma.assetHistory.findFirst({
            where: { assetId: asset.id, action, details },
            select: { id: true },
          });
          if (!history) {
            await prisma.assetHistory.create({
              data: { assetId: asset.id, action, details },
            });
          }
        }
      }
    }
  }

  for (let index = 0; index < 18; index += 1) {
    const itemData = catalogData[index % catalogData.length];
    const item = catalogItems.get(itemData.name);
    const requester =
      index % 2 === 0
        ? studentUsers[index % studentUsers.length]
        : facultyUsers[index % facultyUsers.length];
    if (!item) throw new Error(`Missing service catalog item ${itemData.name}`);

    const status = requestStatuses[index % requestStatuses.length];
    const number = `REQ-2026-${String(index + 1).padStart(5, '0')}`;
    const approvalStatus =
      status === RequestStatus.APPROVED ||
      status === RequestStatus.IN_PROGRESS ||
      status === RequestStatus.FULFILLED
        ? ApprovalStatus.APPROVED
        : status === RequestStatus.REJECTED
          ? ApprovalStatus.REJECTED
          : ApprovalStatus.PENDING;
    const request = await prisma.serviceRequest.upsert({
      where: { number },
      create: {
        number,
        itemId: item.id,
        requesterId: requester.id,
        status,
        details: { campus: 'Main Campus', preferredDate: '2026-12-18' },
      },
      update: {
        itemId: item.id,
        requesterId: requester.id,
        status,
        details: { campus: 'Main Campus', preferredDate: '2026-12-18' },
      },
      select: { id: true, number: true, requesterId: true },
    });

    if (item.requiresApproval) {
      const approvalComment =
        approvalStatus === ApprovalStatus.APPROVED
          ? 'Approved for campus use.'
          : approvalStatus === ApprovalStatus.REJECTED
            ? 'Please provide additional details before resubmitting.'
            : null;
      await prisma.approval.upsert({
        where: { requestId: request.id },
        create: {
          requestId: request.id,
          approverId:
            approvalStatus === ApprovalStatus.PENDING ? null : superAdmin.id,
          status: approvalStatus,
          comments: approvalComment,
        },
        update: {
          approverId:
            approvalStatus === ApprovalStatus.PENDING ? null : superAdmin.id,
          status: approvalStatus,
          comments: approvalComment,
        },
      });
    }

    if (
      status === RequestStatus.APPROVED ||
      status === RequestStatus.REJECTED
    ) {
      const title = `Request ${request.number} ${status.toLowerCase()}`;
      const body =
        status === RequestStatus.APPROVED
          ? 'Your service request has been approved.'
          : 'Your service request was not approved.';
      const exists = await prisma.notification.findFirst({
        where: { userId: request.requesterId, title, body },
        select: { id: true },
      });
      if (!exists) {
        await prisma.notification.create({
          data: {
            userId: request.requesterId,
            title,
            body,
            link: `/?view=Service%20Requests&requestId=${encodeURIComponent(request.id)}`,
          },
        });
      }
    }
  }

  return { demoUserCount: demoUsers.length, incidentCount: incidentRecords.length };
}
