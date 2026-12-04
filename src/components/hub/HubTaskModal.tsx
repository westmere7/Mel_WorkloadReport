import { useEffect, useState } from 'react'
import { Modal } from '../ui/Modal'
import { TaskDetails } from '../TaskDetails'
import { TaskForm } from '../TaskForm'
import { TaskStar } from '../TaskStar'
import { useStore } from '../../data/store'
import { useAuth } from '../../lib/auth'
import type { TaskInput } from '../../types'

/**
 * A task opened from the Videos Hub (a card's "Open task", a video's Task link, the
 * hub Settings table). Everyone sees its details; signed-in team members can also
 * edit it — the whole task, or straight to its assets — without leaving the hub.
 */
export function HubTaskModal({ taskId, onClose, startOn = 'details' }: { taskId: string | null; onClose: () => void; startOn?: 'details' | 'assets' }) {
  const { tasks, updateTask } = useStore()
  const { canEdit } = useAuth()
  const task = taskId ? tasks.find((t) => t.id === taskId) : undefined
  const [mode, setMode] = useState<'details' | 'edit' | 'assets'>('details')
  useEffect(() => setMode(startOn), [taskId, startOn])

  const editing = canEdit && task && mode !== 'details'
  return (
    <Modal
      open={!!task}
      onClose={onClose}
      title={
        editing ? (
          <span className="flex items-center gap-2">
            Edit task
            <TaskStar id={task.id} />
          </span>
        ) : (
          'Task details'
        )
      }
      wide
      closeOnBackdrop={!editing}
    >
      {task &&
        (editing ? (
          <TaskForm
            key={`${task.id}:${mode}`}
            initial={task}
            submitLabel="Save changes"
            initialPanel={mode === 'assets' ? 'assets' : undefined}
            onSubmit={async (input: TaskInput) => {
              await updateTask(task.id, input)
              setMode('details')
            }}
            onCancel={() => setMode('details')}
          />
        ) : (
          <TaskDetails
            task={task}
            onClose={onClose}
            onEdit={canEdit ? () => setMode('edit') : undefined}
            onEditAssets={canEdit ? () => setMode('assets') : undefined}
          />
        ))}
    </Modal>
  )
}
