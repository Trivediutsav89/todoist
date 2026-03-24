import { getDashboardQuickTaskOptions, getDashboardStats } from "@/actions/dashboard";
import { StatsCards } from "@/components/dashboard/stats-cards";
import { DashboardCharts } from "@/components/dashboard/dashboard-charts";
import { RecentActivity } from "@/components/dashboard/recent-activity";
import { QuickTaskWidget } from "@/components/dashboard/quick-task-widget";

export default async function DashboardPage() {
  const [stats, quickTaskProjects] = await Promise.all([
    getDashboardStats(),
    getDashboardQuickTaskOptions(),
  ]);

  return (
    <div className="flex-1 space-y-4 p-8 pt-6">
      <div className="flex items-center justify-between space-y-2">
        <h2 className="text-3xl font-bold tracking-tight">Dashboard</h2>
      </div>

      <StatsCards
        stats={{
          totalProjects: stats.totalProjects,
          totalTasks: stats.totalTasks,
          completedTasks: stats.completedTasks,
          overdueTasks: stats.overdueTasks,
        }}
      />

      <QuickTaskWidget projects={quickTaskProjects} />

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-7">
        <div className="col-span-4">
          <DashboardCharts
            statusData={stats.taskStatusDistribution}
            projectData={stats.projectTaskCounts}
          />
        </div>
        <div className="col-span-3">
          <RecentActivity activity={stats.recentActivity} />
        </div>
      </div>
    </div>
  );
}
