using Microsoft.EntityFrameworkCore;
using ReportingDashboard.Application.Common;
using ReportingDashboard.Domain.Entities;

namespace ReportingDashboard.Infrastructure.Persistence;

public class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options), IAppDbContext
{
    public DbSet<BusinessUnit> BusinessUnits => Set<BusinessUnit>();
    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Producer> Producers => Set<Producer>();
    public DbSet<Carrier> Carriers => Set<Carrier>();
    public DbSet<Insured> Insureds => Set<Insured>();
    public DbSet<Policy> Policies => Set<Policy>();
    public DbSet<DeficiencyMaster> DeficiencyMasters => Set<DeficiencyMaster>();
    public DbSet<Deficiency> Deficiencies => Set<Deficiency>();
    public DbSet<DeficiencyWaiver> Waivers => Set<DeficiencyWaiver>();
    public DbSet<InsuredStatusHistory> StatusHistory => Set<InsuredStatusHistory>();
    public DbSet<NoticeParam> NoticeParams => Set<NoticeParam>();
    public DbSet<AppUser> Users => Set<AppUser>();
    public DbSet<UserColumnPreference> ColumnPreferences => Set<UserColumnPreference>();
    public DbSet<SavedReport> SavedReports => Set<SavedReport>();
    public DbSet<ReportRun> ReportRuns => Set<ReportRun>();

    protected override void OnModelCreating(ModelBuilder b)
    {
        b.Entity<BusinessUnit>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(20).IsRequired();
            e.Property(x => x.Name).HasMaxLength(100).IsRequired();
            e.HasIndex(x => x.Code).IsUnique();
            e.HasOne(x => x.MasterBusinessUnit).WithMany(x => x.Children).HasForeignKey(x => x.MasterBusinessUnitId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Customer>(e =>
        {
            e.Property(x => x.CustomerNumber).HasMaxLength(20).IsRequired();
            e.Property(x => x.Name).HasMaxLength(150).IsRequired();
            e.Property(x => x.Industry).HasMaxLength(80);
            e.Property(x => x.State).HasMaxLength(2);
            e.HasIndex(x => x.CustomerNumber).IsUnique();
            e.HasOne(x => x.BusinessUnit).WithMany().HasForeignKey(x => x.BusinessUnitId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Producer>(e =>
        {
            e.Property(x => x.ProducerCode).HasMaxLength(20).IsRequired();
            e.Property(x => x.Name).HasMaxLength(150).IsRequired();
            e.Property(x => x.City).HasMaxLength(80);
            e.Property(x => x.State).HasMaxLength(2);
        });
        b.Entity<Carrier>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(100).IsRequired();
            e.Property(x => x.AmBestRating).HasMaxLength(5);
            e.HasIndex(x => x.Name).IsUnique();
        });
        b.Entity<Insured>(e =>
        {
            e.Property(x => x.VendorNumber).HasMaxLength(20).IsRequired();
            e.Property(x => x.Name).HasMaxLength(150).IsRequired();
            e.Property(x => x.Address1).HasMaxLength(150);
            e.Property(x => x.City).HasMaxLength(80);
            e.Property(x => x.State).HasMaxLength(2);
            e.Property(x => x.Zip).HasMaxLength(10);
            e.Property(x => x.VendorType).HasMaxLength(50);
            e.Property(x => x.StatusCode).HasMaxLength(5);
            e.Property(x => x.RiskClass).HasMaxLength(20);
            e.Property(x => x.StatusDate).HasColumnType("date");
            e.Property(x => x.ActivationDate).HasColumnType("date");
            e.Property(x => x.LastReviewedDate).HasColumnType("date");
            e.HasIndex(x => x.VendorNumber).IsUnique();
            e.HasIndex(x => x.StatusCode);
            e.HasOne(x => x.Customer).WithMany().HasForeignKey(x => x.CustomerId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.BusinessUnit).WithMany().HasForeignKey(x => x.BusinessUnitId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Producer).WithMany().HasForeignKey(x => x.ProducerId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<Policy>(e =>
        {
            e.Property(x => x.InsuranceType).HasMaxLength(50);
            e.Property(x => x.PolicyNumber).HasMaxLength(30).IsRequired();
            e.Property(x => x.LimitAmount).HasPrecision(18, 2);
            e.Property(x => x.EffectiveDate).HasColumnType("date");
            e.Property(x => x.ExpirationDate).HasColumnType("date");
            e.HasIndex(x => x.ExpirationDate);
            e.HasOne(x => x.Insured).WithMany(x => x.Policies).HasForeignKey(x => x.InsuredId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Carrier).WithMany().HasForeignKey(x => x.CarrierId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<DeficiencyMaster>(e =>
        {
            e.Property(x => x.Code).HasMaxLength(20).IsRequired();
            e.Property(x => x.Name).HasMaxLength(150).IsRequired();
            e.Property(x => x.Category).HasMaxLength(50);
            e.Property(x => x.Severity).HasMaxLength(10);
            e.HasIndex(x => x.Code).IsUnique();
        });
        b.Entity<Deficiency>(e =>
        {
            e.Property(x => x.InsuranceType).HasMaxLength(50);
            e.Property(x => x.PolicyNumber).HasMaxLength(30);
            e.Property(x => x.RequiredAmount).HasPrecision(18, 2);
            e.Property(x => x.ActualText).HasMaxLength(100);
            e.Property(x => x.ExpirationDate).HasColumnType("date");
            e.Property(x => x.CreatedDate).HasColumnType("date");
            e.HasOne(x => x.Insured).WithMany(x => x.Deficiencies).HasForeignKey(x => x.InsuredId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.DeficiencyMaster).WithMany().HasForeignKey(x => x.DeficiencyMasterId).OnDelete(DeleteBehavior.Restrict);
            e.HasOne(x => x.Producer).WithMany().HasForeignKey(x => x.ProducerId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<DeficiencyWaiver>(e =>
        {
            e.Property(x => x.ReasonCode).HasMaxLength(25);
            e.Property(x => x.AuthorizedBy).HasMaxLength(255);
            e.Property(x => x.AddedBy).HasMaxLength(255);
            e.Property(x => x.Remarks).HasMaxLength(255);
            e.Property(x => x.EffectiveDate).HasColumnType("date");
            e.Property(x => x.ExpirationDate).HasColumnType("date");
            e.Property(x => x.AddedDate).HasColumnType("date");
            e.HasIndex(x => new { x.DeficiencyId, x.InsuredId }).IsUnique(); // legacy: one waiver per deficiency/vendor
            e.HasOne(x => x.Deficiency).WithMany(x => x.Waivers).HasForeignKey(x => x.DeficiencyId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<InsuredStatusHistory>(e =>
        {
            e.Property(x => x.StatusCode).HasMaxLength(5);
            e.Property(x => x.Date).HasColumnType("date");
            e.HasIndex(x => x.Date);
            e.HasOne(x => x.Insured).WithMany().HasForeignKey(x => x.InsuredId).OnDelete(DeleteBehavior.Restrict);
        });
        b.Entity<NoticeParam>(e => e.Property(x => x.VendorType).HasMaxLength(50));
        b.Entity<AppUser>(e =>
        {
            e.Property(x => x.UserName).HasMaxLength(100).IsRequired();
            e.Property(x => x.DisplayName).HasMaxLength(100);
            e.Property(x => x.Email).HasMaxLength(150);
            e.Property(x => x.Role).HasMaxLength(50);
            e.Property(x => x.PasswordHash).HasMaxLength(500);
            e.Property(x => x.IsActive).HasDefaultValue(true);
            e.HasIndex(x => x.UserName).IsUnique();
            e.HasIndex(x => x.Email);
        });
        b.Entity<UserColumnPreference>(e =>
        {
            e.Property(x => x.UserName).HasMaxLength(100).IsRequired();
            e.Property(x => x.ReportId).HasMaxLength(50).IsRequired();
            e.HasIndex(x => new { x.UserName, x.ReportId }).IsUnique();
        });
        b.Entity<SavedReport>(e =>
        {
            e.Property(x => x.UserName).HasMaxLength(100).IsRequired();
            e.Property(x => x.Name).HasMaxLength(120).IsRequired();
            e.Property(x => x.Description).HasMaxLength(500);
            e.Property(x => x.ReportId).HasMaxLength(50).IsRequired();
            e.HasIndex(x => x.UserName);
        });
        b.Entity<ReportRun>(e =>
        {
            e.Property(x => x.UserName).HasMaxLength(100).IsRequired();
            e.Property(x => x.ReportId).HasMaxLength(50).IsRequired();
            e.Property(x => x.Source).HasMaxLength(20);
            e.Property(x => x.ExportFormat).HasMaxLength(10);
            e.Property(x => x.NaturalLanguageQuery).HasMaxLength(500);
            e.HasIndex(x => x.RunAt);
            e.HasIndex(x => new { x.ReportId, x.RunAt });
        });
    }
}
