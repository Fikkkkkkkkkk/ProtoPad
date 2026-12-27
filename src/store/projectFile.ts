import { type Project, STARTER_PYTHON, STARTER_SKETCH, useCircuit } from './circuit';
import { parseCircuit, serializeCircuit } from './persistence';
import { useSimulation } from './simulation';

const EXTENSION = '.protopad.json';
/** What the project's file contains, so that we know after a reload whether it is out of date. */
const FILE_KEY = 'protopad.file';

export const UNTITLED = 'Untitled project';

const EMPTY: Project = {
  name: '',
  parts: [],
  wires: [],
  sketch: STARTER_SKETCH,
  python: STARTER_PYTHON,
};

/** Without what Windows and other systems do not allow in a name. */
export function fileNameOf(name: string) {
  const allowed = [...name]
    .map((c) => (c < ' ' || '\\/:*?"<>|'.includes(c) ? ' ' : c))
    .join('')
    .replace(/\s+/g, ' ')
    .replace(/^[ .]+|[ .]+$/g, '');
  return (allowed || UNTITLED) + EXTENSION;
}

/** Reads a project file. One that has no name in it is named after the file. */
export async function readProject(file: File): Promise<Project> {
  const project = parseCircuit(await file.text());
  return { ...project, name: project.name || file.name.replace(/(\.protopad)?\.json$/i, '') };
}

function remember(contents: string) {
  try {
    localStorage.setItem(FILE_KEY, contents);
  } catch (error) {
    console.error('Could not remember what was saved', error);
  }
}

/** Whether replacing the project would lose something that is in no file. */
export function hasUnsavedChanges() {
  const contents = serializeCircuit(useCircuit.getState());
  if (contents === serializeCircuit(useCircuit.getInitialState())) return false;
  try {
    return contents !== localStorage.getItem(FILE_KEY);
  } catch {
    return true;
  }
}

/** Replaces the project, and forgets everything about the one before it. */
export function openProject(project: Project) {
  useSimulation.getState().stop();
  useSimulation.setState({
    controls: {},
    diagnostics: [],
    error: null,
    hasEnded: false,
    serial: '',
  });
  useCircuit.getState().loadProject(project);
  remember(serializeCircuit(project));
}

export const newProject = () => openProject(EMPTY);

/** Saves the project as a file, which the browser puts among its downloads. */
export function saveProject() {
  const project = useCircuit.getState();
  const contents = serializeCircuit(project);
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileNameOf(project.name);
  link.click();
  // The browser still reads it for a moment.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  remember(contents);
}
