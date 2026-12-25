import { Fragment, useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconCanvas, IconEcommerce, IconStoryboard } from '../../app/AppSidebarIcons'
import { CatLogo } from '../../app/CatLogo'
import { usePlatform } from '../../app/providers/PlatformProvider'
import { QinghuaWordmark } from '../../app/QinghuaWordmark'
import type { ProjectListItem } from '../../domain/project/project'
import {
  projectRoute,
  WORKBENCHES,
  WORKBENCH_ORDER,
  type WorkbenchId,
} from '../../domain/shared/workbench'
import { subscribeProjectsChanged } from '../../state/project/projectEvents'
import { createProjectRepository } from '../../state/project/repository'
import { Icon, Plus } from '../../ui/icon'
import { ProjectsPage } from '../ProjectsPage/ProjectsPage'
import { HomeAgentComposer } from './HomeAgentComposer'
import { HomeFeaturedMedia } from './HomeFeaturedMedia'
import { HomeMcpLauncherBar } from './HomeMcpLauncherBar'
import styles from './HomePage.module.css'

const HOME_TAGLINE = '让每一次创作都变得轻松'
const HOME_TAGLINE_CHARS = [...HOME_TAGLINE]

const WORKBENCH_COPY: Record<WorkbenchId, string> = {
  canvas: '多节点非线性编排与多模型协作生成',
  ecommerce: '商品套图、棚拍换景与详情视觉批量产出',
  storyboard: '剧本分集、角色一致与连载分镜板制作',
}

const WORKBENCH_ICON: Record<WorkbenchId, () => ReactNode> = {
  canvas: () => <IconCanvas px={24} />,
  ecommerce: () => <IconEcommerce px={24} />,
  storyboard: () => <IconStoryboard px={24} />,
}

function formatUpdatedLabel(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return ''
  const diffMin = Math.max(0, Math.round((Date.now() - timestamp) / 60000))
  if (diffMin < 1) return '刚刚更新'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const diffHour = Math.round(diffMin / 60)
  if (diffHour < 24) return `${diffHour} 小时前`
  const d = new Date(timestamp)
  return `${d.getMonth() + 1}/${d.getDate()}`
}

function formatFeaturedMetaParts(project: ProjectListItem): string[] {
  const parts: string[] = [WORKBENCHES[project.workbench].label]
  const updated = formatUpdatedLabel(project.updatedAt)
  if (updated) parts.push(updated)
  if (project.workbench === 'canvas' || project.nodeCount > 0) {
    parts.push(`${project.nodeCount} 个节点`)
  }
  return parts
}

/**
 * Unified Studio Launchpad: Agent Composer + Studio Bento (latest canvas mini preview & 3 workbenches) + Project Library.
 */
export function HomePage() {
  const platform = usePlatform()
  const navigate = useNavigate()

  const repoRef = useRef<ReturnType<typeof createProjectRepository> | null>(null)
  if (!repoRef.current) repoRef.current = createProjectRepository(platform.storage)

  const pageRef = useRef<HTMLElement | null>(null)
  const spotRafRef = useRef<number | null>(null)

  const [latestProject, setLatestProject] = useState<ProjectListItem | null>(null)
  const [featuredHasMedia, setFeaturedHasMedia] = useState(false)
  const [creatingWb, setCreatingWb] = useState<WorkbenchId | null>(null)

  useEffect(() => {
    return () => {
      if (spotRafRef.current !== null) cancelAnimationFrame(spotRafRef.current)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    const loadLatest = async () => {
      try {
        await platform.storage.open()
        const items = await repoRef.current!.list()
        if (cancelled) return
        const sorted = [...items].sort((a, b) => b.updatedAt - a.updatedAt)
        const populated = sorted.find((item) => item.nodeCount > 0 || Boolean(item.coverHash))
        setLatestProject(populated ?? sorted[0] ?? null)
      } catch {
        if (!cancelled) setLatestProject(null)
      }
    }
    void loadLatest()
    const unsubscribe = subscribeProjectsChanged(() => {
      void loadLatest()
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [platform.storage])

  const handlePagePointerMove = (event: PointerEvent<HTMLElement>) => {
    if (
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ||
        document.documentElement.getAttribute('data-motion') === 'reduced')
    ) {
      return
    }
    const el = pageRef.current
    if (!el) return
    const { clientX, clientY } = event
    if (spotRafRef.current !== null) cancelAnimationFrame(spotRafRef.current)
    spotRafRef.current = requestAnimationFrame(() => {
      spotRafRef.current = null
      const rect = el.getBoundingClientRect()
      el.style.setProperty('--spot-x', `${Math.round(clientX - rect.left)}px`)
      el.style.setProperty('--spot-y', `${Math.round(clientY - rect.top + el.scrollTop)}px`)
      el.style.setProperty('--spot-opacity', '1')
    })
  }

  const handlePagePointerLeave = () => {
    if (spotRafRef.current !== null) {
      cancelAnimationFrame(spotRafRef.current)
      spotRafRef.current = null
    }
    pageRef.current?.style.setProperty('--spot-opacity', '0')
  }

  const handleCreateWorkbench = async (workbench: WorkbenchId) => {
    if (creatingWb) return
    setCreatingWb(workbench)
    try {
      const created = await repoRef.current!.create({ workbench })
      navigate(projectRoute(workbench, created.id))
    } finally {
      setCreatingWb(null)
    }
  }

  return (
    <main
      ref={pageRef}
      className={styles.page}
      data-home-page
      data-home-studio
      onPointerMove={handlePagePointerMove}
      onPointerLeave={handlePagePointerLeave}
    >
      <div className={styles.stageBackdrop} data-home-backdrop aria-hidden="true">
        <div className={styles.stageDotsBase} />
        <div className={styles.stageDotsLit} />
        <div className={styles.stageHalo} />
      </div>
      <div className={styles.container}>
        <section className={styles.hero} data-home-hero aria-label="轻画 Agent 启动台">
          <div className={styles.brandRow}>
            <div className={styles.brandLockup}>
              <CatLogo size={96} className={styles.logo} />
              <div className={styles.brandTextStack} data-home-wordmark-stack>
                <h1 className={styles.wordmarkHeading}>
                  <QinghuaWordmark className={styles.wordmark} />
                </h1>
                <p
                  className={styles.subtitle}
                  data-home-subtitle
                  aria-label={HOME_TAGLINE}
                >
                  {HOME_TAGLINE_CHARS.map((char, idx) => (
                    <span key={idx}>{char}</span>
                  ))}
                </p>
              </div>
            </div>
          </div>
          <HomeAgentComposer scrollContainerRef={pageRef} />
        </section>

        <HomeMcpLauncherBar />

        <section className={styles.bento} aria-label="最近创作与工作台入口">
          <button
            type="button"
            className={featuredHasMedia ? `${styles.featuredCard} ${styles.featuredCardMedia}` : styles.featuredCard}
            data-home-featured-project={latestProject?.id ?? 'empty'}
            data-home-featured-has-media={featuredHasMedia ? 'true' : 'false'}
            disabled={creatingWb !== null}
            onClick={() => {
              if (latestProject) {
                navigate(projectRoute(latestProject.workbench, latestProject.id))
              } else {
                void handleCreateWorkbench('canvas')
              }
            }}
          >
            <HomeFeaturedMedia project={latestProject} onMediaChange={setFeaturedHasMedia} />
            <div className={styles.featuredTop}>
              <span className={styles.eyebrow} data-home-featured-meta>
                {latestProject ? (
                  formatFeaturedMetaParts(latestProject).map((part, idx) => (
                    <Fragment key={idx}>
                      {idx > 0 ? <span aria-hidden="true">·</span> : null}
                      <span>{part}</span>
                    </Fragment>
                  ))
                ) : (
                  <span>新建首个画布</span>
                )}
              </span>
            </div>
            <div className={styles.featuredBottom}>
              <h2 className={styles.featuredTitle} data-home-featured-title>
                {latestProject ? latestProject.name : '开始第一个轻画项目'}
              </h2>
            </div>
          </button>

          <div className={styles.workbenchDeck}>
            {WORKBENCH_ORDER.map((id, idx) => {
              const wb = WORKBENCHES[id]
              return (
                <button
                  key={id}
                  type="button"
                  className={styles.wbCard}
                  data-home-new={id === 'canvas' ? '' : undefined}
                  data-home-workbench={id}
                  disabled={creatingWb !== null}
                  onClick={() => void handleCreateWorkbench(id)}
                >
                  <div className={styles.wbLeft}>
                    <span className={styles.wbIconBox} aria-hidden>
                      {WORKBENCH_ICON[id]()}
                    </span>
                    <div className={styles.wbCopy}>
                      <span className={styles.wbTitleRow}>
                        <span className={styles.wbTitle}>{wb.label}</span>
                        <span className={styles.wbIndex}>{String(idx + 1).padStart(2, '0')}</span>
                      </span>
                      <span className={styles.wbDesc}>{WORKBENCH_COPY[id]}</span>
                    </div>
                  </div>
                  <span className={styles.wbArrow} aria-hidden>
                    <Icon icon={Plus} size="sm" />
                  </span>
                </button>
              )
            })}
          </div>
        </section>

        <section className={styles.librarySection} aria-label="全部项目">
          <ProjectsPage embedded />
        </section>
      </div>
    </main>
  )
}
