Insight Reports - packaged build (Windows x64)
==============================================

What is inside
  app\        The ASP.NET Core API with the compiled Angular app in app\wwwroot.
              Self-contained: no .NET runtime needs to be installed.
  run.cmd     Starts it on http://localhost:5200
  IIS-DEPLOYMENT.txt  Hosting it in IIS (physical path = the app folder; LocalDB does not work under IIS)

Requirements on the machine
  * Windows 10/11 x64
  * Network access to the SQL Server configured in app\appsettings.json
    (ConnectionStrings:ReportingDb - currently 192.168.92.172, SQL login, port 1433).
    The database "ReportingDashboard" is created and filled with demo data on first start
    if it does not exist. Use another server with ConnectionStrings__ReportingDb.
    No SQL Server? Run without a database (data is lost when it stops):
        set Database__Provider=InMemory
        run.cmd

Start
  1. Double-click run.cmd (or run it from a command prompt).
  2. Enter the password you want the demo accounts to use (or press Enter to keep the
     one already stored in the database).
  3. Open http://localhost:5200 and sign in:
        demo.admin    (Administrator)   demo.admin@example.com
        demo.manager  (Manager)         demo.manager@example.com
        demo.user     (Analyst)         demo.analyst@example.com

Settings (environment variables, set before run.cmd)
  ASPNETCORE_URLS           Address/port, default http://localhost:5200
  Auth__DemoUserPassword    Demo account password (skips the prompt)
  ConnectionStrings__ReportingDb   Another SQL Server database
  Database__Provider        SqlServer (default) or InMemory
  Ai__ApiKey                Anthropic API key for live AI (otherwise demo AI mode)

Notes
  * In Production the session cookie is marked Secure. Browsers accept it on
    http://localhost; to open the app from other machines, host it behind HTTPS
    (IIS, a reverse proxy, or Kestrel with a certificate).
  * Swagger (API documentation) is at /swagger.
