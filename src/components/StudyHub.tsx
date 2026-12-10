import type { StudyFile } from '../types';
import FileUpload from './FileUpload';

interface StudyHubProps {
    files : StudyFile[];
    isLoading?: boolean;
    onFilesAdded: (files: StudyFile[]) => void;
    onOpenMaterial: (file: StudyFile) => void;
}

const StudyHub = ({
    files,
    isLoading = false,
    onFilesAdded,
    onOpenMaterial,
}: StudyHubProps) => {
    return (
        <section className="study-hub">
            <h1>What are you learning today?</h1>

            <FileUpload onFilesAdded={onFilesAdded} />

            <section className="study-hub-materials">
                <h2>Recent materials</h2>

                {files.length===0 ? (
                    isLoading ? null : (
                        <p className="study-hub-empty">
                            Add your first material
                        </p>
                    )
                ) : (
                    <ul className="study-hub-material-list">
                       {files.map((file) => (
                        <li key={file.id}>
                            <button 
                                type="button"
                                className="study-hub-material"
                                onClick={() => onOpenMaterial(file)}
                            >
                                {file.name}
                            </button>
                        </li>
                       ))} 
                    </ul>
                )}
            </section>
        </section>
    );
};

export default StudyHub;