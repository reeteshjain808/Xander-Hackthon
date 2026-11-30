IF OBJECT_ID(N'[__EFMigrationsHistory]') IS NULL
BEGIN
    CREATE TABLE [__EFMigrationsHistory] (
        [MigrationId] nvarchar(150) NOT NULL,
        [ProductVersion] nvarchar(32) NOT NULL,
        CONSTRAINT [PK___EFMigrationsHistory] PRIMARY KEY ([MigrationId])
    );
END;
GO

BEGIN TRANSACTION;
IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [BusinessUnits] (
        [Id] int NOT NULL IDENTITY,
        [Code] nvarchar(20) NOT NULL,
        [Name] nvarchar(100) NOT NULL,
        [MasterBusinessUnitId] int NULL,
        CONSTRAINT [PK_BusinessUnits] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_BusinessUnits_BusinessUnits_MasterBusinessUnitId] FOREIGN KEY ([MasterBusinessUnitId]) REFERENCES [BusinessUnits] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Carriers] (
        [Id] int NOT NULL IDENTITY,
        [Name] nvarchar(100) NOT NULL,
        [AmBestRating] nvarchar(5) NOT NULL,
        CONSTRAINT [PK_Carriers] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [ColumnPreferences] (
        [Id] int NOT NULL IDENTITY,
        [UserName] nvarchar(100) NOT NULL,
        [ReportId] nvarchar(50) NOT NULL,
        [LayoutJson] nvarchar(max) NOT NULL,
        [UpdatedAt] datetime2 NOT NULL,
        CONSTRAINT [PK_ColumnPreferences] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [DeficiencyMasters] (
        [Id] int NOT NULL IDENTITY,
        [Code] nvarchar(20) NOT NULL,
        [Name] nvarchar(150) NOT NULL,
        [Category] nvarchar(50) NOT NULL,
        [Severity] nvarchar(10) NOT NULL,
        CONSTRAINT [PK_DeficiencyMasters] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [NoticeParams] (
        [Id] int NOT NULL IDENTITY,
        [VendorType] nvarchar(50) NOT NULL,
        [NcnsDays] int NOT NULL,
        CONSTRAINT [PK_NoticeParams] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Producers] (
        [Id] int NOT NULL IDENTITY,
        [ProducerCode] nvarchar(20) NOT NULL,
        [Name] nvarchar(150) NOT NULL,
        [City] nvarchar(80) NOT NULL,
        [State] nvarchar(2) NOT NULL,
        CONSTRAINT [PK_Producers] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [ReportRuns] (
        [Id] bigint NOT NULL IDENTITY,
        [UserName] nvarchar(100) NOT NULL,
        [ReportId] nvarchar(50) NOT NULL,
        [Source] nvarchar(20) NOT NULL,
        [ExportFormat] nvarchar(10) NULL,
        [NaturalLanguageQuery] nvarchar(500) NULL,
        [QueryJson] nvarchar(max) NOT NULL,
        [RecordCount] int NOT NULL,
        [DurationMs] int NOT NULL,
        [RunAt] datetime2 NOT NULL,
        CONSTRAINT [PK_ReportRuns] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [SavedReports] (
        [Id] int NOT NULL IDENTITY,
        [UserName] nvarchar(100) NOT NULL,
        [Name] nvarchar(120) NOT NULL,
        [Description] nvarchar(500) NOT NULL,
        [ReportId] nvarchar(50) NOT NULL,
        [QueryJson] nvarchar(max) NOT NULL,
        [LayoutJson] nvarchar(max) NULL,
        [IsFavorite] bit NOT NULL,
        [CreatedAt] datetime2 NOT NULL,
        [LastRunAt] datetime2 NULL,
        CONSTRAINT [PK_SavedReports] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Users] (
        [Id] int NOT NULL IDENTITY,
        [UserName] nvarchar(100) NOT NULL,
        [DisplayName] nvarchar(100) NOT NULL,
        [Email] nvarchar(150) NOT NULL,
        [Role] nvarchar(50) NOT NULL,
        CONSTRAINT [PK_Users] PRIMARY KEY ([Id])
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Customers] (
        [Id] int NOT NULL IDENTITY,
        [CustomerNumber] nvarchar(20) NOT NULL,
        [Name] nvarchar(150) NOT NULL,
        [Industry] nvarchar(80) NOT NULL,
        [State] nvarchar(2) NOT NULL,
        [BusinessUnitId] int NOT NULL,
        CONSTRAINT [PK_Customers] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Customers_BusinessUnits_BusinessUnitId] FOREIGN KEY ([BusinessUnitId]) REFERENCES [BusinessUnits] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Insureds] (
        [Id] int NOT NULL IDENTITY,
        [VendorNumber] nvarchar(20) NOT NULL,
        [Name] nvarchar(150) NOT NULL,
        [Address1] nvarchar(150) NOT NULL,
        [City] nvarchar(80) NOT NULL,
        [State] nvarchar(2) NOT NULL,
        [Zip] nvarchar(10) NOT NULL,
        [VendorType] nvarchar(50) NOT NULL,
        [StatusCode] nvarchar(5) NOT NULL,
        [StatusDate] date NULL,
        [ActivationDate] date NOT NULL,
        [RiskClass] nvarchar(20) NOT NULL,
        [LastReviewedDate] date NOT NULL,
        [CustomerId] int NOT NULL,
        [BusinessUnitId] int NOT NULL,
        [ProducerId] int NOT NULL,
        CONSTRAINT [PK_Insureds] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Insureds_BusinessUnits_BusinessUnitId] FOREIGN KEY ([BusinessUnitId]) REFERENCES [BusinessUnits] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Insureds_Customers_CustomerId] FOREIGN KEY ([CustomerId]) REFERENCES [Customers] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Insureds_Producers_ProducerId] FOREIGN KEY ([ProducerId]) REFERENCES [Producers] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Deficiencies] (
        [Id] int NOT NULL IDENTITY,
        [InsuredId] int NOT NULL,
        [DeficiencyMasterId] int NOT NULL,
        [InsuranceType] nvarchar(50) NOT NULL,
        [PolicyNumber] nvarchar(30) NOT NULL,
        [RequiredAmount] decimal(18,2) NULL,
        [ActualText] nvarchar(100) NOT NULL,
        [ExpirationDate] date NULL,
        [ProducerId] int NULL,
        [CreatedDate] date NOT NULL,
        CONSTRAINT [PK_Deficiencies] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Deficiencies_DeficiencyMasters_DeficiencyMasterId] FOREIGN KEY ([DeficiencyMasterId]) REFERENCES [DeficiencyMasters] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Deficiencies_Insureds_InsuredId] FOREIGN KEY ([InsuredId]) REFERENCES [Insureds] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Deficiencies_Producers_ProducerId] FOREIGN KEY ([ProducerId]) REFERENCES [Producers] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Policies] (
        [Id] int NOT NULL IDENTITY,
        [InsuredId] int NOT NULL,
        [InsuranceType] nvarchar(50) NOT NULL,
        [PolicyNumber] nvarchar(30) NOT NULL,
        [CarrierId] int NOT NULL,
        [EffectiveDate] date NOT NULL,
        [ExpirationDate] date NOT NULL,
        [LimitAmount] decimal(18,2) NOT NULL,
        CONSTRAINT [PK_Policies] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Policies_Carriers_CarrierId] FOREIGN KEY ([CarrierId]) REFERENCES [Carriers] ([Id]) ON DELETE NO ACTION,
        CONSTRAINT [FK_Policies_Insureds_InsuredId] FOREIGN KEY ([InsuredId]) REFERENCES [Insureds] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [StatusHistory] (
        [Id] bigint NOT NULL IDENTITY,
        [InsuredId] int NOT NULL,
        [Date] date NOT NULL,
        [IsCompliant] bit NOT NULL,
        [StatusCode] nvarchar(5) NOT NULL,
        [BusinessUnitId] int NOT NULL,
        CONSTRAINT [PK_StatusHistory] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_StatusHistory_Insureds_InsuredId] FOREIGN KEY ([InsuredId]) REFERENCES [Insureds] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE TABLE [Waivers] (
        [Id] int NOT NULL IDENTITY,
        [DeficiencyId] int NOT NULL,
        [InsuredId] int NOT NULL,
        [EffectiveDate] date NOT NULL,
        [ExpirationDate] date NOT NULL,
        [ReasonCode] nvarchar(25) NOT NULL,
        [AuthorizedBy] nvarchar(255) NOT NULL,
        [AddedBy] nvarchar(255) NOT NULL,
        [AddedDate] date NOT NULL,
        [Remarks] nvarchar(255) NOT NULL,
        CONSTRAINT [PK_Waivers] PRIMARY KEY ([Id]),
        CONSTRAINT [FK_Waivers_Deficiencies_DeficiencyId] FOREIGN KEY ([DeficiencyId]) REFERENCES [Deficiencies] ([Id]) ON DELETE NO ACTION
    );
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_BusinessUnits_Code] ON [BusinessUnits] ([Code]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_BusinessUnits_MasterBusinessUnitId] ON [BusinessUnits] ([MasterBusinessUnitId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Carriers_Name] ON [Carriers] ([Name]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_ColumnPreferences_UserName_ReportId] ON [ColumnPreferences] ([UserName], [ReportId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Customers_BusinessUnitId] ON [Customers] ([BusinessUnitId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Customers_CustomerNumber] ON [Customers] ([CustomerNumber]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Deficiencies_DeficiencyMasterId] ON [Deficiencies] ([DeficiencyMasterId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Deficiencies_InsuredId] ON [Deficiencies] ([InsuredId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Deficiencies_ProducerId] ON [Deficiencies] ([ProducerId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_DeficiencyMasters_Code] ON [DeficiencyMasters] ([Code]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Insureds_BusinessUnitId] ON [Insureds] ([BusinessUnitId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Insureds_CustomerId] ON [Insureds] ([CustomerId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Insureds_ProducerId] ON [Insureds] ([ProducerId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Insureds_StatusCode] ON [Insureds] ([StatusCode]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Insureds_VendorNumber] ON [Insureds] ([VendorNumber]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Policies_CarrierId] ON [Policies] ([CarrierId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Policies_ExpirationDate] ON [Policies] ([ExpirationDate]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_Policies_InsuredId] ON [Policies] ([InsuredId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_ReportRuns_ReportId_RunAt] ON [ReportRuns] ([ReportId], [RunAt]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_ReportRuns_RunAt] ON [ReportRuns] ([RunAt]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_SavedReports_UserName] ON [SavedReports] ([UserName]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_StatusHistory_Date] ON [StatusHistory] ([Date]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE INDEX [IX_StatusHistory_InsuredId] ON [StatusHistory] ([InsuredId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Users_UserName] ON [Users] ([UserName]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    CREATE UNIQUE INDEX [IX_Waivers_DeficiencyId_InsuredId] ON [Waivers] ([DeficiencyId], [InsuredId]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130062118_InitialCreate'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261130062118_InitialCreate', N'9.0.11');
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130095815_AddAuthentication'
)
BEGIN
    ALTER TABLE [Users] ADD [FailedLoginCount] int NOT NULL DEFAULT 0;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130095815_AddAuthentication'
)
BEGIN
    ALTER TABLE [Users] ADD [IsActive] bit NOT NULL DEFAULT CAST(1 AS bit);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130095815_AddAuthentication'
)
BEGIN
    ALTER TABLE [Users] ADD [LastLoginUtc] datetime2 NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130095815_AddAuthentication'
)
BEGIN
    ALTER TABLE [Users] ADD [LockoutEndUtc] datetime2 NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130095815_AddAuthentication'
)
BEGIN
    ALTER TABLE [Users] ADD [PasswordHash] nvarchar(500) NULL;
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130095815_AddAuthentication'
)
BEGIN
    CREATE INDEX [IX_Users_Email] ON [Users] ([Email]);
END;

IF NOT EXISTS (
    SELECT * FROM [__EFMigrationsHistory]
    WHERE [MigrationId] = N'20261130095815_AddAuthentication'
)
BEGIN
    INSERT INTO [__EFMigrationsHistory] ([MigrationId], [ProductVersion])
    VALUES (N'20261130095815_AddAuthentication', N'9.0.11');
END;

COMMIT;
GO

